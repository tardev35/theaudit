// คู่มือใช้งาน — หน้าเดียว เลื่อนอ่าน มีสารบัญด้านข้าง (เนื้อหาอัปเดตตามฟีเจอร์ที่มีจริงในระบบ)
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { BookOpen, Bot, CircleCheck, Film, ListChecks, Receipt, Settings, ShieldCheck, TriangleAlert, Users, Wallet } from 'lucide-react'
import { Badge, Card, cx } from '../components/ui/ui'
import { ResultBadge } from '../components/ui/badges'
import { useAuth } from '../lib/auth'

const SECTIONS = [
  { id: 'overview', th: 'ภาพรวมระบบ', icon: Wallet },
  { id: 'results', th: 'ความหมายของผลตรวจ', icon: ListChecks },
  { id: 'engine', th: 'ตรวจอัตโนมัติ (Audit Engine)', icon: Bot },
  { id: 'video', th: 'วิธีอัดวิดีโอ Statement', icon: Film },
  { id: 'telegram', th: 'วิธี export สลิปจาก Telegram', icon: Receipt },
  { id: 'review', th: 'รีวิวและตัดสินรายการ', icon: CircleCheck },
  { id: 'register', th: 'ทะเบียนบัญชีและ Master Mapping', icon: ShieldCheck },
  { id: 'roles', th: 'สิทธิ์ผู้ใช้', icon: Users },
  { id: 'settings', th: 'ค่าใช้จ่ายและการตั้งค่า', icon: Settings },
  { id: 'faq', th: 'ปัญหาที่พบบ่อย', icon: TriangleAlert },
]

function H2({ id, icon: Icon, children }) {
  return (
    <h2 id={id} className="flex scroll-mt-24 items-center gap-2 text-lg font-bold text-fg">
      <span className="flex size-8 items-center justify-center rounded-lg bg-accent-soft text-accent-ink"><Icon className="size-4" aria-hidden /></span>
      {children}
    </h2>
  )
}
const P = ({ children }) => <p className="max-w-[72ch] text-sm leading-6 text-fg">{children}</p>
const Ul = ({ children }) => <ul className="grid max-w-[72ch] list-disc gap-1.5 pl-5 text-sm leading-6 text-fg">{children}</ul>
const Ol = ({ children }) => <ol className="grid max-w-[72ch] list-decimal gap-2 pl-5 text-sm leading-6 text-fg">{children}</ol>
const Note = ({ tone = 'info', children }) => (
  <div className={cx('max-w-[72ch] rounded-xl border px-4 py-3 text-sm leading-6', tone === 'warn' ? 'border-warn/40 bg-warn-soft text-fg' : 'border-line bg-surface-2 text-fg')}>{children}</div>
)
const K = ({ children }) => <kbd className="rounded border border-line bg-surface-2 px-1.5 py-0.5 text-[12px] text-fg">{children}</kbd>

export default function Manual() {
  const { can } = useAuth()
  const [active, setActive] = useState(SECTIONS[0].id)
  useEffect(() => {
    const els = SECTIONS.map((s) => document.getElementById(s.id)).filter(Boolean)
    const io = new IntersectionObserver((entries) => {
      const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
      if (top) setActive(top.target.id)
    }, { rootMargin: '-20% 0px -70% 0px' })
    els.forEach((el) => io.observe(el))
    return () => io.disconnect()
  }, [])

  return (
    <div className="grid gap-5 xl:grid-cols-[220px_minmax(0,1fr)]">
      <nav aria-label="สารบัญ" className="hidden xl:block">
        <div className="sticky top-20 grid gap-0.5 rounded-2xl border border-line bg-surface p-2">
          {SECTIONS.map((s) => (
            <a key={s.id} href={`#${s.id}`} className={cx('flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px]', active === s.id ? 'bg-accent-soft font-medium text-accent-ink' : 'text-muted hover:bg-surface-2 hover:text-fg')}>
              <s.icon className="size-3.5 shrink-0" aria-hidden />{s.th}
            </a>
          ))}
        </div>
      </nav>

      <Card className="grid gap-10 px-6 py-6 sm:px-8">
        <header className="grid gap-2">
          <Badge tone="accent" icon={BookOpen} className="w-fit">คู่มือใช้งาน · User guide</Badge>
          <h1 className="text-2xl font-bold tracking-tight text-fg">Central Audit Platform — คู่มือสำหรับทีมตรวจสอบ</h1>
          <P>ระบบนี้ใช้ตรวจรายการ ฝาก / ถอน / โอนทุน ของบัญชี TrueWallet ทุกแบรนด์ เทียบข้อมูลหลังบ้าน (PEDPRO) กับหลักฐานจริง คือสลิปที่พนักงานส่งในกลุ่ม Telegram และวิดีโอ Statement ของวอลเล็ท
            ผลตรวจทุกแถวดูย้อนหลังได้ กรองตามแบรนด์/วันที่ได้ และติดตามเคสจนปิดได้ในที่เดียว</P>
        </header>

        <section className="grid gap-3">
          <H2 id="overview" icon={Wallet}>ภาพรวมระบบ</H2>
          <Ul>
            <li><b>หน้าหลัก</b> — ภาพรวมทุกแบรนด์ตามช่วงวันที่ที่เลือกด้านบน (ตัวกรอง แบรนด์ / วันที่ ติดไปทุกเมนู)</li>
            <li><b>ฝ่าย TrueWallet → หน้าบ้าน</b> — แท็บ <b>ฝาก</b>, <b>ถอน</b> (รายการและเคส), <b>ทะเบียนบัญชี</b> (ใครเข้ากะ ใช้วอลเล็ทไหน), <b>นำเข้าข้อมูล</b>, และ <b>ตรวจอัตโนมัติ</b></li>
            <li><b>รายการมีข้อสังเกต</b> — รวมทุกแถวที่เป็น REVIEW / VIOLATION พร้อมสถานะเคส · <b>ประวัติการตรวจสอบ</b> — รอบนำเข้าแต่ละครั้ง · <b>รายงาน</b> — สรุปรายแบรนด์/รายวัน ส่งออก CSV ได้</li>
            <li>ผลตรวจเข้าระบบได้ 3 ทาง: (1) Cowork ส่งผ่าน Audit API ตาม PROMPT 1 / PROMPT 2, (2) นำเข้าไฟล์ชีท/CSV, (3) <b>ตรวจอัตโนมัติ</b> ที่ระบบอ่านสลิปและวิดีโอเอง</li>
          </Ul>
        </section>

        <section className="grid gap-3">
          <H2 id="results" icon={ListChecks}>ความหมายของผลตรวจ</H2>
          <div className="grid max-w-[72ch] gap-2 text-sm">
            {[
              ['MATCH', 'MATCH', 'ถูกต้อง: PEDPRO + สลิป + วิดีโอ ตรงกันทั้งสามแหล่ง (ยอด เวลา ผู้รับ)'],
              ['REVIEW', 'REVIEW', 'มีข้อสงสัย ต้องมีคนดูเพิ่ม เช่น ไม่มีสลิปแต่เงินออกจริง, จ่ายจาก "บัญชีอื่น" ที่ไม่ได้อัดวิดีโอ, ยอดสลิปไม่ตรง — เปิดเคสให้ติดตาม'],
              ['VIOLATION', 'VIOLATION', 'ผิดกฎ เช่น "ไม่ได้โอน" (ระบบบอกจ่ายแล้วแต่ไม่มีสลิปและไม่อยู่ในวิดีโอ), สลิปตรงแต่ไม่พบในคลิป (สลิปอาจปลอม), โอนออกนอกระบบ — เปิดเคส'],
              ['PENDING', 'รอตรวจคลิป', 'ตรวจ PEDPRO + สลิปแล้ว รอเทียบวิดีโอ Statement ตอนปิดกะ — ยังไม่นับเป็นข้อสังเกต ไม่เปิดเคส'],
            ].map(([r, l, d]) => (
              <div key={r} className="flex items-start gap-3 rounded-xl border border-line bg-surface-2 px-3 py-2"><span className="w-28 shrink-0 pt-0.5"><ResultBadge result={r} label={l} /></span><span className="leading-6 text-fg">{d}</span></div>
            ))}
          </div>
          <P>สีสถานะเหมือนกันทุกหน้า (เขียว / เหลือง / แดง) และมีข้อความกำกับเสมอ ตารางตัดสินรายการถอนฉบับเต็มอยู่ใน docs/AUDIT-API.md หัวข้อ 4.1</P>
          <P><b>เคส</b> มี 3 สถานะ: เปิด → กำลังตรวจ → ปิดเคสแล้ว แก้ได้จากหน้ารายละเอียดรายการ (คลิกแถว) ผู้ที่มีสิทธิ์ auditor ขึ้นไป แบรนด์จะ "ผ่าน" ในการ์ดสรุปทะเบียนบัญชีเมื่อเคส REVIEW/VIOLATION ของวันนั้นปิดครบ</P>
        </section>

        <section className="grid gap-3">
          <H2 id="engine" icon={Bot}>ตรวจอัตโนมัติ (Audit Engine)</H2>
          <P>1 งาน = 1 แบรนด์ · 1 วัน · 1 วอลเล็ทที่อัดวิดีโอ Statement ระบบจะอ่านเฟรมวิดีโอและสลิปด้วย Claude แล้ว<b>จับคู่ด้วยกฎเดียวกับที่ทีมใช้</b> คนดูเฉพาะรายการที่ระบบติดป้าย "ต้องตรวจ" (ปกติ 2–5 รายการต่อวอลเล็ท-วัน) ใช้เวลาประมาณ 5–8 นาทีต่องาน</P>
          <Ol>
            <li><b>สร้างงาน</b> — ฝ่าย TrueWallet → หน้าบ้าน → ตรวจอัตโนมัติ → <K>สร้างงานตรวจ</K> เลือกแบรนด์ วันที่ และวอลเล็ท (ถ้ามีทะเบียนบัญชีของวันนั้น เลือกจากปุ่มได้เลย)</li>
            <li><b>ข้อมูล PEDPRO</b> — ทำได้ 2 แบบ (เลือกอย่างใดอย่างหนึ่ง):
              <ul className="mt-1 grid list-[circle] gap-1 pl-5">
                <li><b>ให้ Claude เก็บ</b>: กด <K>คำสั่งให้ Claude in Chrome</K> → คัดลอกไปวางให้ Claude in Chrome / Cowork <b>ของคนที่ล็อกอิน PEDPRO และ theaudit อยู่</b> (คนเดียวทำให้ทุกแบรนด์ได้ ไม่ต้องให้พนักงานทุกคนมี) Claude จะเก็บหน้า <i>รายงาน → รายงานการเงิน → บัญชี TRUEW</i> ทั้งเงินเข้าและเงินออกครบทุกหน้า แล้วส่งเข้าระบบเอง</li>
                <li><b>วางตารางเอง</b>: กด <K>วางตารางเอง</K> → ในหน้ารายงานการเงินตั้งต่อหน้า 50 ลากคลุมตารางแล้วคัดลอก มาวางทีละหน้าจนครบ (ทั้งแท็บเงินเข้าและเงินออก) ใส่ "ทั้งหมด N รายการ" ให้ระบบเช็คว่าครบ ใช้ได้กับทุกคนที่มีสิทธิ์ auditor ไม่ต้องมี Claude</li>
              </ul>
              ระบบปฏิเสธถ้าจำนวน/ยอดรวมไม่ตรง เมื่อสำเร็จ การ์ด PEDPRO ในหน้างานจะขึ้นจำนวนรายการ</li>
            <li><b>วอลเล็ทที่ใช้ข้ามแบรนด์</b> (รับฝากที่แบรนด์หนึ่ง แต่จ่ายถอนที่อีกแบรนด์ เช่น KK / TG): ถ้าการ์ด PEDPRO ขึ้น "เงินเข้า 0" ให้เก็บรายงานการเงินของ<b>แบรนด์ที่รับฝาก</b>เพิ่ม
              โดยเลือกแบรนด์นั้นในหน้าต่างคำสั่ง/วางตาราง (บัญชีและวันเดิม) ระบบรวมทุกแบรนด์ของวอลเล็ทเข้างานเดียวกัน และบันทึกผลแต่ละรายการใต้แบรนด์ที่ PEDPRO รายงาน</li>
            <li><b>อัปโหลดวิดีโอ Statement</b> — คลิปของวอลเล็ทนั้น (mp4/mov) ดูข้อกำหนดการอัดในหัวข้อถัดไป ไฟล์ใหญ่ระบบแบ่งส่งให้เอง</li>
            <li><b>อัปโหลด export ของ Telegram</b> — zip ที่ได้จากหัวข้อ "วิธี export สลิปจาก Telegram" ระบบจะหาห้องของแบรนด์ให้เอง ถ้าเลือกไม่ได้จะมีช่องให้เลือกห้อง</li>
            <li><b>เริ่มประมวลผล</b> — ปุ่มจะกดได้เมื่อครบ 3 อย่าง ระหว่างรอดู progress ได้ (ตัดเฟรม → อ่านเฟรม → ปิดรอยต่อ → กู้ยอดที่ถูกบัง → อ่านสลิป → จับคู่)</li>
            <li><b>รีวิว</b> — เมื่อสถานะเป็น "พร้อมรีวิว" ดูหัวข้อ "รีวิวและตัดสินรายการ"</li>
            <li><b>บันทึกผลเข้าระบบ</b> — ผลลงหน้าฝาก/ถอน แดชบอร์ด และรายงานตามปกติ รายการที่ยังไม่ตัดสินจะเป็น REVIEW พร้อมเปิดเคส ถ้าวันนั้นมีแถว "รอตรวจคลิป" จาก PROMPT 1 อยู่แล้ว ระบบจะอัปเดตแถวเดิม ไม่สร้างซ้ำ</li>
            <li><b>แชร์รายงาน</b> (ไม่บังคับ) — สร้างลิงก์หน้ารายงานที่เปิดได้โดยไม่ต้องล็อกอิน ไม่มี username ชื่อลูกค้าแบบย่อ เบอร์ 4 ตัวท้าย ใช้ส่งให้หัวหน้า/ทีมดู</li>
          </Ol>
          <Note>งานหนึ่งตรวจได้เฉพาะวอลเล็ทที่อัดวิดีโอ รายการถอนที่จ่ายจากวอลเล็ทอื่นของแบรนด์เดียวกัน (เช่น กะดึก) ต้องสร้างงานของวอลเล็ทนั้นแยก หรือให้ Cowork ตรวจตาม PROMPT 2 ตามเดิม</Note>
        </section>

        <section className="grid gap-3">
          <H2 id="video" icon={Film}>วิธีอัดวิดีโอ Statement ให้ระบบอ่านได้ครบ</H2>
          <Ul>
            <li>เปิดแอป TrueMoney → รายการ → แท็บ <b>รายการโอน/รับ</b> แล้วอัดหน้าจอตั้งแต่รายการแรกของกะจนถึงรายการล่าสุด <b>ก่อนปิดกะทุกครั้ง</b> (คลิปที่หยุดก่อนรายการสุดท้าย ระบบจะตรวจส่วนท้ายไม่ได้)</li>
            <li><b>ปิดปุ่มลอย (AssistiveTouch)</b> ก่อนอัด ปุ่มจะบังตัวเลขยอดเงิน แม้ระบบจะกู้ได้จากเฟรมข้างเคียง แต่ถ้าบังตลอดจะต้องให้คนดู</li>
            <li>เลื่อนช้าสม่ำเสมอ หรือหยุดหน้าจอละประมาณ 1 วินาที ไม่ต้องเลื่อนกลับ</li>
            <li>1 คลิปต่อ 1 วอลเล็ท ไม่สลับบัญชีกลางคลิป ปิดการแจ้งเตือนที่จะเด้งทับรายการ</li>
            <li>ส่งไฟล์ต้นฉบับ (ไม่ผ่านการบีบอัดของแชท) ความยาว 1–3 นาทีต่อกะเป็นปกติ</li>
          </Ul>
        </section>

        <section className="grid gap-3">
          <H2 id="telegram" icon={Receipt}>วิธี export สลิปจาก Telegram</H2>
          <Ol>
            <li>เปิด <b>Telegram Desktop</b> → เข้ากลุ่มสลิป (กลุ่มหลักที่มีห้องของทุกแบรนด์) → เมนู <K>⋮</K> → <b>Export chat history</b></li>
            <li>ติ๊กเฉพาะ <b>Photos</b> (เอา Videos, Files, Stickers ออก) · Format เลือก <b>JSON</b> หรือ HTML ก็ได้ · Size limit เลื่อนให้สูงสุด</li>
            <li>ช่วงเวลา: From = วันที่ตรวจ 00:00 ถึงเช้าวันถัดไป (ครอบกะดึกที่ข้ามเที่ยงคืน) ยิ่งแคบ ไฟล์ยิ่งเล็ก</li>
            <li>รอ export เสร็จ จะได้โฟลเดอร์ <code className="rounded bg-surface-2 px-1">ChatExport_…</code> → คลิกขวา → <b>Compress to ZIP</b> ทั้งโฟลเดอร์ แล้วอัปโหลด zip นั้นในหน้างาน</li>
          </Ol>
          <Note>export ทั้งกลุ่มได้เลย ระบบแยกห้องของแบรนด์ให้เอง (ดูจากรหัสแบรนด์ ชื่อเล่น และเลขวอลเล็ทในข้อความ) และอ่านเฉพาะรูปในช่วงเวลาของกะ</Note>
          <Note>
            <b>ทำ export หลังรายการถอนสุดท้ายของกะแล้วเท่านั้น</b> — ไฟล์ export มีเฉพาะข้อความที่ส่งก่อนเวลาที่กด export สลิปที่โพสต์หลังจากนั้นจะไม่อยู่ในไฟล์
            และระบบจะรายงานว่า "ไม่มีสลิป" ถ้าเกิดกรณีนี้ หน้างานจะบอกว่าไฟล์จบที่กี่โมง ให้ export ใหม่แล้วอัปโหลดทับ แล้วกดประมวลผลอีกครั้ง
          </Note>
        </section>

        <section className="grid gap-3">
          <H2 id="review" icon={CircleCheck}>รีวิวและตัดสินรายการ</H2>
          <P>หน้างานแสดง 4 ตัวเลขบนสุด (รายการที่ตรวจ / MATCH หรือ ตรงกับทีม / รอคนตัดสิน / REVIEW) กระทบยอด 3 แหล่ง และตาราง <b>"ให้คนตรวจขั้นสุดท้าย"</b> ซึ่งเป็นงานของคน</P>
          <Ul>
            <li><b>คลิกแถว</b> → แผงด้านขวาแสดงเฟรมวิดีโอ ณ วินาทีที่ระบบพบ (หรือบอกว่าไม่พบ) รูปสลิป และเหตุผลที่ระบบติดป้าย</li>
            <li>กด <K>ยืนยัน MATCH</K> เมื่อเห็นในคลิปว่าเงินออก/เข้าจริงตรงยอด · <K>ให้เป็น REVIEW</K> เมื่อยังสรุปไม่ได้หรือต้องตามต่อ · <K>ให้เป็น VIOLATION</K> เมื่อยืนยันว่าไม่พบจริง (สลิปปลอม / ไม่ได้โอน) ใส่หมายเหตุได้</li>
            <li>ป้ายที่พบบ่อย: <b>ไม่พบในคลิป</b> (มีสลิปแต่หาในวิดีโอไม่เจอ หรือคลิปหยุดก่อน) · <b>ไม่มีสลิป</b> (เงินออกจริงแต่ไม่มีสลิปในกลุ่ม) · <b>ยอดถูกบัง</b> (ปุ่มลอยบังทุกเฟรม) · <b>ตรวจโอนทุน</b> (สลิปโอนเข้าบัญชีบริษัทแต่ไม่พบในคลิป) · <b>ไม่พบหลักฐาน</b></li>
            <li>ส่วน "สิ่งที่ระบบเจอเพิ่ม" คือของที่ไม่มีใน PEDPRO เช่น เงินเข้าในคลิปที่ไม่มีรายการฝาก หรือคำขอถอนในกลุ่มที่ไม่ได้จ่าย ควรดูทุกครั้ง</li>
            <li>ถ้าแบรนด์-วันนั้นเคยมีผลที่ทีมตรวจเอง ระบบจะเทียบให้ (คอลัมน์ "ผลทีม"): ✓ ตรงกัน · ⏳ รอคน · 👁 ทีมหาไม่เจอแต่ระบบพบ · ✗ ต่างกัน</li>
          </Ul>
        </section>

        <section className="grid gap-3">
          <H2 id="register" icon={ShieldCheck}>ทะเบียนบัญชีและ Master Mapping</H2>
          <Ul>
            <li><b>ทะเบียนบัญชีประจำวัน</b> — ใครเข้ากะ ใช้วอลเล็ทเลขท้ายอะไร ส่ง statement แบบไหน นำเข้าได้จากไฟล์ชีท / วางจากชีท / รูปภาพ (ระบบอ่านให้ แล้วตรวจก่อนบันทึกเสมอ) หรือให้ Cowork ส่งผ่าน API แถวที่แก้ในระบบจะไม่ถูกนำเข้าทับ</li>
            <li><b>การ์ดสรุปทะเบียนบัญชี</b> — ภาพสรุปรายวันต่อแบรนด์ บันทึกเป็นรูปส่งในแชทได้ ผลต่อแบรนด์เป็น "ผ่าน" เมื่อเคสของวันนั้นปิดครบ</li>
            <li><b>Master Mapping (บัญชีทั้งหมด)</b> — บัญชีที่อนุญาตของแต่ละแบรนด์ สถานะ หลัก / สำรอง / ห้ามใช้ และประเภท ฝาก / ถอน แก้ได้เฉพาะผู้ดูแลระบบ ใช้ตรวจว่าจ่ายจากบัญชีที่ถูกต้องไหม</li>
            <li><b>ซิงก์จาก PEDPRO</b> (ปุ่มในหน้า บัญชีทั้งหมด, ผู้ดูแลระบบ) — ระบบล็อกอิน PEDPRO เองแล้วอ่านหน้า "จัดการธนาคาร" ทุกแบรนด์ ปรับสถานะวอลเล็ทให้: ถอน+ฝาก เปิด = หลัก · เปิดด้านเดียว = สำรอง · ปิดทั้งคู่หรือไม่พบ = ห้ามใช้
              วอลเล็ทที่ย้ายแบรนด์จะย้ายแถวตาม (ชื่อเล่นคงอยู่) วอลเล็ทใหม่ถูกเพิ่มเป็น <code className="rounded bg-surface-2 px-1">TW-รอระบุ-ชื่อ-4ท้าย</code> ให้ผู้ดูแลเติมชื่อเล่นทีหลัง
              <b>ควรกดทุกวันก่อนเริ่มตรวจ</b> เพราะวอลเล็ทที่เปิดใช้เปลี่ยนเกือบทุกวัน</li>
          </Ul>
        </section>

        <section className="grid gap-3">
          <H2 id="roles" icon={Users}>สิทธิ์ผู้ใช้</H2>
          <Ul>
            <li><b>viewer</b> — ดูทุกหน้าและรายงาน · <b>auditor</b> — + นำเข้าข้อมูล อัปเดตเคส สร้าง/รันงานตรวจอัตโนมัติ ตัดสินรายการ บันทึกผล · <b>admin</b> — + ผู้ใช้ ตั้งค่าระบบ แบรนด์ Master Mapping ลบรอบนำเข้า</li>
            <li>ระบบเช็คสิทธิ์ที่เซิร์ฟเวอร์เสมอ ปุ่มที่ไม่มีสิทธิ์จะถูกซ่อน</li>
          </Ul>
        </section>

        <section className="grid gap-3">
          <H2 id="settings" icon={Settings}>ค่าใช้จ่ายและการตั้งค่า</H2>
          <Ul>
            <li>การตรวจอัตโนมัติใช้ Claude API อ่านภาพประมาณ 300 ภาพต่อวอลเล็ท-วัน ค่าใช้จ่ายโดยประมาณ (ราคา Anthropic พ.ย. 2026): <b>Haiku 5.5 ≈ ฿5</b> · Sonnet 5.5 ≈ ฿90 · Opus 5.5 ≈ ฿180 หน้างานแสดงจำนวนครั้งและค่าใช้จ่ายโดยประมาณของแต่ละงาน</li>
            <li>เลือกโมเดล จำนวนภาพที่อ่านพร้อมกัน และจำนวนวันที่เก็บไฟล์วิดีโอ ได้ที่ <Link to="/settings" className="text-accent-ink hover:underline">ตั้งค่าระบบ → ตรวจอัตโนมัติ</Link> (ผู้ดูแลระบบ)</li>
            <li>วิดีโอต้นฉบับถูกลบหลังครบกำหนด (ค่าเริ่มต้น 3 วัน) ระบบเก็บเฉพาะเฟรมที่ใช้ตรวจ ไฟล์ zip ของ Telegram จะถูกลบเมื่อลบงาน</li>
          </Ul>
        </section>

        <section className="grid gap-3">
          <H2 id="faq" icon={TriangleAlert}>ปัญหาที่พบบ่อย</H2>
          <div className="grid max-w-[72ch] gap-3 text-sm leading-6">
            {[
              ['ส่งข้อมูล PEDPRO แล้วได้ error "ไม่ตรง"', 'Claude เก็บไม่ครบทุกหน้า หรือยอดรวมที่จดไม่ตรง ให้ตั้ง "ต่อหน้า" เป็น 50 เก็บจนครบทุกหน้า นับให้เท่ากับ "ทั้งหมด N รายการ" แล้วส่งใหม่ (ระบบแทนที่ข้อมูลเดิมให้)'],
              ['อัปโหลดไฟล์ไม่สำเร็จ', 'ตรวจว่าไฟล์เป็น mp4/mov หรือ zip จริง ไฟล์ใหญ่ระบบแบ่งส่งทีละ 48 MB อยู่แล้ว ถ้ายังไม่ผ่านให้ export Telegram เฉพาะช่วงวันที่ที่ใช้เพื่อให้ไฟล์เล็กลง'],
              ['ระบบเลือกห้องของแบรนด์ใน export ไม่ได้', 'เลือกห้องเองจากรายการ (ดูจำนวนรูปและตัวอย่างข้อความ) ห้องของแบรนด์มักมีข้อความ "เริ่มใช้กะ…" และเลขวอลเล็ท 4 ตัวท้าย'],
              ['รายการท้ายกะขึ้น "ไม่มีสลิป" ทั้งที่มีสลิปในกลุ่ม', 'ไฟล์ Telegram export ถูกทำก่อนสลิปใบนั้นถูกส่ง (การ์ด "สลิป Telegram" บอกว่าไฟล์จบที่กี่โมง) ให้ export ใหม่หลังรายการสุดท้าย อัปโหลดทับ แล้วกดประมวลผลอีกครั้ง'],
              ['มีรายการ "ไม่พบในคลิป" หลายรายการช่วงท้ายกะ', 'คลิปหยุดอัดก่อนรายการสุดท้าย ดูส่วนท้ายใน statement เองแล้วตัดสิน และย้ำพนักงานให้อัดถึงรายการล่าสุดก่อนปิดกะ'],
              ['รายการเดียวกันขึ้น 2 แถวหลังบันทึกผล', 'เกิดเมื่อข้อมูลวันเดียวกันถูกส่งจากทั้งชีทและ API ด้วยเวลาคนละแบบ ให้ใช้ทางเดียวต่อแบรนด์-วัน (ระบบจับคู่แถวเดิมด้วย Username + ยอด + เวลาใกล้เคียง)'],
              ['ประมวลผลไม่สำเร็จ ข้อความ 429', 'Claude API ถูกเรียกถี่เกิน ลด "อ่านภาพพร้อมกัน" ในตั้งค่าระบบ แล้วกดประมวลผลใหม่ (งานเริ่มใหม่ตั้งแต่ต้น ไม่เสียข้อมูลที่อัปโหลด)'],
              ['ผลตรวจจากเฟสเก่า (ชีท / Cowork) ยังใช้ได้ไหม', 'ได้ ทุกทางเขียนลงตารางเดียวกัน แดชบอร์ดและเคสรวมกัน ตรวจอัตโนมัติเป็นทางเลือกเพิ่ม ไม่ได้แทนทันที'],
            ].map(([q, a]) => (
              <div key={q} className="rounded-xl border border-line bg-surface-2 px-4 py-3"><p className="font-semibold text-fg">{q}</p><p className="mt-1 text-muted">{a}</p></div>
            ))}
          </div>
          <P>เอกสารสำหรับผู้ดูแลและ Cowork: <code className="rounded bg-surface-2 px-1">docs/AUDIT-API.md</code> (ข้อความสั่งงาน PROMPT 1 / 2 และตารางตัดสิน) · <code className="rounded bg-surface-2 px-1">docs/DEPLOY.md</code> · <code className="rounded bg-surface-2 px-1">docs/ROADMAP.md</code>{can.write ? '' : ' (ขอจากผู้ดูแลระบบ)'}</P>
        </section>
      </Card>
    </div>
  )
}
