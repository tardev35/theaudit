// The instruction a team member pastes to Claude in Chrome to collect PEDPRO's รายงานการเงิน for one wallet-day
// and post it into theaudit. Runs in a logged-in theaudit tab, so no token is needed.
export function pedproPrompt(job, origin = window.location.origin) {
  const [y, m, d] = job.job_date.split('-')
  const dmy = `${d}/${m}/${y}`
  return `## เก็บรายงานการเงิน PEDPRO เข้า theaudit — แบรนด์ ${job.brand} วันที่ ${dmy} วอลเล็ท *${job.wallet}

ใช้ Claude in Chrome ดูอย่างเดียว ห้ามกดปุ่มที่สร้าง/แก้/ยกเลิกรายการใน PEDPRO

1. PEDPRO: ดรอปดาวน์มุมขวาบนเลือกแบรนด์ "${job.brand.toLowerCase()}-${job.brand}" → เมนู รายงาน → รายงานการเงิน
2. ช่วงวันที่ธุรกรรม ${dmy} ถึง ${dmy} → กด ค้นหา
3. ในตาราง "ภาพรวมตามบัญชีธนาคาร" จดตัวเลขของแถว TRUEW ที่เลขบัญชีลงท้าย ${job.wallet}: เงินเข้า, เงินออก, จำนวนรายการ แล้วคลิกแถวนั้น
4. หน้าต่าง "รายการธุรกรรม": ตั้ง "ต่อหน้า" เป็น 50 (มากที่สุด)
   - แท็บ เงินออก: เก็บทุกหน้าจนครบ คอลัมน์ วันที่ถอน (เอาเฉพาะเวลา HH:MM), Username, ยอด (ตัวเลขไม่มีเครื่องหมาย), บัญชีลูกค้า (ตัดคำว่า TRUEW ออก; ถ้ามีข้อความบรรทัดสอง เช่น "บัตรหาย" ให้ตัดทิ้ง)
   - แท็บ เงินเข้า: เก็บทุกหน้าแบบเดียวกัน
   - จำนวนแถวที่เก็บได้ต้องเท่ากับ "ทั้งหมด N รายการ" ของแต่ละแท็บ ไม่เท่าให้เก็บใหม่ ห้ามส่งข้อมูลไม่ครบ
5. เปิดแท็บ ${origin} (ล็อกอินค้างไว้แล้ว) แล้วรันโค้ดนี้ในแท็บนั้น (เติมข้อมูลที่เก็บมา):
(async () => {
  const res = await fetch('/api/audit/pedpro', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      brand: '${job.brand}', date: '${job.job_date}', wallet: '${job.wallet}',
      totals: { inCount: 0, inSum: 0, outCount: 0, outSum: 0 }, // จากข้อ 3–4: จำนวนและยอดรวมของเงินเข้า/เงินออก
      inflow: [ ['HH:MM', 'username', 100.00, 'บัญชีลูกค้า'] ],
      outflow: [ ['HH:MM', 'username', 300.00, 'บัญชีลูกค้า'] ],
    }),
  });
  return JSON.stringify(await res.json());
})()
   - ถ้าได้ error "ไม่ตรง" แปลว่าเก็บไม่ครบ ให้กลับไปเก็บใหม่
   - ถ้าได้ status 401 ให้ล็อกอิน theaudit ในแท็บนั้นก่อน
6. ตอบกลับด้วยผลลัพธ์ที่ได้ (in/out count และ sum)

หมายเหตุ: ถ้าในแบรนด์นี้บัญชี *${job.wallet} มีแต่เงินออก (เงินเข้า 0) แสดงว่าวอลเล็ทนี้รับฝากที่แบรนด์อื่น — ให้ทำซ้ำข้อ 1–5 กับแบรนด์นั้น
โดยเปลี่ยน brand ในโค้ดเป็นรหัสแบรนด์นั้น (วันที่และ wallet เท่าเดิม) theaudit จะรวมทุกแบรนด์ของวอลเล็ทนี้เข้างานเดียวกันเอง`
}
