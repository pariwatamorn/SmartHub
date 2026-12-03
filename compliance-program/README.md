# Compliance Risk Assessment & Annual Compliance Program (DRAFT v0.2)

ร่างระบบประเมินความเสี่ยงด้าน compliance (CRA) และการกำกับ Annual Compliance Program สำหรับ SmartHub

| ไฟล์ | เนื้อหา |
| --- | --- |
| `KTB_Compliance_Risk_Assessment_Annual_Program.xlsx` | Parameters, Risk Area Taxonomy (L1/L2), Obligation Register, CRA ราย Compliance Risk Area, Annual Plan, Issue Tracker (SLA), KRI (RAG), Blue Book Mapping, Approval Log |
| `build_workbook.py` | สคริปต์สร้าง workbook: `python3 build_workbook.py <output.xlsx>` |
| `cra-prototype.html` | Prototype หน้าเว็บ: ประเมินราย Risk Area, heatmap I×L, Inherent − QRM = Residual, แผนทดสอบรายไตรมาส |

## วิธีประเมิน (v0.2)

- หน่วยประเมิน = Compliance Risk Area (Regulation Library Level 2) ภายใต้ Compliance Group (Level 1)
- Inherent = Impact × Likelihood (1–25) → ระดับ 1–4 (Low / Medium / High / Very High)
- QRM = 4 องค์ประกอบตาม Fed SR 95-51 ให้คะแนน 1–4 → rating ตาม OCC Risk Assessment System (Strong −2, Satisfactory −1, Insufficient 0, Weak 0 + remediation)
- Residual level = max(1, Inherent level − QRM credit) → กำหนดความถี่ทดสอบใน Annual Compliance Program

เอกสารออกแบบฉบับเต็มอยู่ใน Claude Docs (ลิงก์ใน PR)

**สถานะ:** ยังไม่ map กับ Blue Book (คู่มือภายใน KTB) — คอลัมน์ Blue Book ref ทั้งหมดเป็น "ต้องตรวจสอบ"
ค่าคะแนน เกณฑ์ SLA และความถี่ทดสอบเป็นค่าเสนอเบื้องต้น ข้อมูลในแถวตัวอย่างไม่ใช่ข้อมูลจริง

> ข้อมูลนี้เป็นการสนับสนุนการพิจารณาเบื้องต้น มิใช่ความเห็นทางกฎหมายที่สิ้นสุด โปรดสอบทานโดยผู้รับผิดชอบและตรวจสอบกับฉบับกฎเกณฑ์ล่าสุดก่อนนำไปใช้
