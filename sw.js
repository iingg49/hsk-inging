/* service worker ของคลังคำจีน HSK
   ทำสองอย่าง: ให้ติดตั้งลงหน้าจอเป็นแอปได้ และเปิดได้แม้ไม่มีเน็ตหลังเคยเปิดแล้วครั้งหนึ่ง

   กับดักที่ต้องหลบ: service worker ที่แคชผิดจะเสิร์ฟของเก่าตลอดไปโดยไม่มีใครรู้
   (กับดักเดียวกับ DATA_V แต่หนักกว่า เพราะแม้รีโหลดก็ไม่หาย)
   จึงแยกสองแบบ
     หน้าหลักและไฟล์ที่ไม่มีเลขรุ่น   เน็ตก่อน แคชเป็นแค่ทางสำรองตอนออฟไลน์
                                      อัปเดตถึงผู้ใช้ทันทีที่ออนไลน์
     ไฟล์ที่มีเลขรุ่นใน URL (?v=)     แคชก่อน เพราะเนื้อหาไม่มีวันเปลี่ยน
     และ d3 จาก cdnjs                 เปลี่ยนเมื่อไรก็เปลี่ยน URL ของใหม่จึงไม่ชนแคชเก่า */
const CACHE = 'i-love-hsk-14';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* เก็บลงแคชเฉพาะคำตอบที่ใช้ได้
   ต้องโคลนก่อนส่งคำตอบให้หน้าเว็บ ไม่งั้นหน้าเว็บอ่านเนื้อหาไปก่อนแล้วโคลนไม่ได้
   ไฟล์ข้ามโดเมนที่โหลดผ่าน <script> ได้คำตอบแบบ opaque (สถานะ 0) ยอมเก็บเฉพาะของที่มีเลขรุ่น */
function keep(req, res, allowOpaque) {
  if (res && (res.ok || (allowOpaque && res.type === 'opaque'))) {
    const copy = res.clone();
    caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
  }
  return res;
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (!/^https?:$/.test(url.protocol)) return;

  const versioned = url.searchParams.has('v') || url.hostname === 'cdnjs.cloudflare.com';

  if (versioned && req.mode !== 'navigate') {
    e.respondWith(
      caches.match(req).then(hit => hit || fetch(req).then(res => keep(req, res, true)))
    );
    return;
  }

  e.respondWith(
    fetch(req)
      .then(res => keep(req, res, false))
      .catch(() => caches.match(req, {ignoreSearch: req.mode === 'navigate'})
        .then(hit => hit || (req.mode === 'navigate' ? caches.match('./') : undefined))
        .then(hit => hit || new Response('ออฟไลน์อยู่ และยังไม่เคยโหลดหน้านี้ไว้', {
          status: 503, headers: {'Content-Type': 'text/plain; charset=utf-8'}
        })))
  );
});
