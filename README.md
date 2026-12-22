# SmartHub — Compliance Management Platform

แพลตฟอร์มบริหารงานกำกับแบบหลายผู้ใช้: RCM, Obligation, นโยบาย, การควบคุม, CRA, KRI, ACP, Work paper, Issue/CAPA, รายงาน และ audit trail พร้อม maker–checker ที่บังคับฝั่ง server

```bash
SMARTHUB_DB=./data/demo.db npm run seed-demo
```

```bash
SMARTHUB_DB=./data/demo.db npm start
```

เปิด http://127.0.0.1:8080 · รายละเอียด บทบาท และสิ่งที่ต้องทำก่อนใช้จริง: [docs/platform.md](docs/platform.md)

## แอป CRA & ACP แบบ standalone (`app/`)

ระบบสนับสนุนการตัดสินใจของ KTB Smart Legal & Compliance Hub สำหรับ
1. **ประเมินความเสี่ยงด้าน Compliance (CRA)** — Inherent → Control → Residual อธิบายที่มาทุกขั้น
2. **กำหนด Annual Compliance Program (ACP)** แบบ risk-based เป็นร่างให้มนุษย์ทบทวน/อนุมัติ
3. **แนะนำผู้รับผิดชอบ** — คู่มือหลักการ เกณฑ์การให้คะแนน และ RACI ในระบบ
4. **ควบคุมตามเกณฑ์ Blue Book** — ชุดตรวจ 12 ข้อ (แม่แบบ ปรับให้ตรงฉบับจริงได้)

### เริ่มใช้งาน
เปิด `app/index.html` ในเบราว์เซอร์ (ไม่มี dependency, ไม่ส่งข้อมูลออกภายนอก)

```bash
npm test
```

## โครงสร้าง
| ไฟล์ | หน้าที่ |
|---|---|
| `app/config.js` | เกณฑ์ประเมิน, ระดับความเสี่ยง, กติกา ACP, เกณฑ์ Blue Book (แก้ไขที่นี่) |
| `app/engine.js` | ตรรกะคำนวณ/สร้าง ACP/ตรวจ Blue Book (pure functions) |
| `app/app.js`, `index.html`, `styles.css` | หน้าจอผู้ใช้ |
| `app/sample-data.js` | ข้อมูลสมมติสำหรับอบรม |
| `docs/methodology.md` | หลักการประเมินและการกำหนด ACP |
| `docs/user-guide.md` | คู่มือแยกตามบทบาท |
| `server/` | แพลตฟอร์ม: domain/workflow, business logic, auth, HTTP, SQLite |
| `web/` | หน้าจอแพลตฟอร์ม |
| `docs/platform.md` | คู่มือแพลตฟอร์ม |
| `tests/` | unit และ HTTP tests |

> ⚠️ เกณฑ์ Blue Book ในระบบเป็นแม่แบบ ต้องเทียบและใส่ข้ออ้างอิงจาก Blue Book ฉบับที่มีผลบังคับใช้ก่อนใช้งานจริง
>
> ข้อมูลนี้เป็นการสนับสนุนการพิจารณาเบื้องต้น มิใช่ความเห็นทางกฎหมายที่สิ้นสุด โปรดสอบทานโดยผู้รับผิดชอบและตรวจสอบกับฉบับกฎเกณฑ์ล่าสุดก่อนนำไปใช้
