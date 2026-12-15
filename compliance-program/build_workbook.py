import sys
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.formatting.rule import CellIsRule, FormulaRule
from openpyxl.utils import get_column_letter

OUT = sys.argv[1]
wb = Workbook()
HDR = PatternFill("solid", fgColor="00A1E0")
HF = Font(bold=True, color="FFFFFF")
EX = PatternFill("solid", fgColor="FFF5D6")
thin = Side(style="thin", color="BFBFBF")
B = Border(left=thin, right=thin, top=thin, bottom=thin)
RED = PatternFill("solid", fgColor="F8CBAD"); ORG = PatternFill("solid", fgColor="FCE4D6")
YEL = PatternFill("solid", fgColor="FFF2CC"); GRN = PatternFill("solid", fgColor="E2EFDA")

REGS = ["BOT", "AMLO", "SEC", "NACC", "OIC", "PDPC", "Credit Info Committee", "OCPB",
        "NCSA", "MDES", "ETDA", "RD", "FPO", "Others"]


def table(ws, headers, rows, widths=None, start=1):
    for c, h in enumerate(headers, 1):
        cell = ws.cell(row=start, column=c, value=h)
        cell.fill, cell.font, cell.border = HDR, HF, B
        cell.alignment = Alignment(wrap_text=True, vertical="center")
    for r, row in enumerate(rows, start + 1):
        for c, v in enumerate(row, 1):
            cell = ws.cell(row=r, column=c, value=v)
            cell.border = B
            cell.alignment = Alignment(wrap_text=True, vertical="top")
    if widths:
        for i, w in enumerate(widths, 1):
            ws.column_dimensions[get_column_letter(i)].width = w
    ws.freeze_panes = ws.cell(row=start + 1, column=1)


# README
ws = wb.active; ws.title = "README"
lines = [
    "KTB Compliance Risk Assessment & Annual Compliance Program — Workbook (DRAFT v0.2)",
    "จัดทำ: DBR / SmartHub | สถานะ: ร่างเพื่อสอบทาน — ยังไม่ map กับ Blue Book (รอเนื้อหาคู่มือ)",
    "",
    "หน่วยประเมิน = Compliance Risk Area (Regulation Library Level 2) ภายใต้ Compliance Group (Level 1)",
    "สูตร: Inherent Risk = Impact × Likelihood (1–25 → ระดับ 1–4)  |  Residual Risk = Inherent level − QRM credit (ต่ำสุด 1)",
    "QRM ประเมิน 4 องค์ประกอบ (Fed SR 95-51) และให้ rating 4 ระดับ (OCC Risk Assessment System): Strong / Satisfactory / Insufficient / Weak",
    "",
    "ลำดับการใช้งาน:",
    "1) Parameters — DBR ปรับเกณฑ์ตาม risk appetite และ Blue Book (ค่าปัจจุบันเป็นค่าเสนอ)",
    "2) Risk_Area_Taxonomy — รายการ Level 1 / Level 2 (แทนด้วย taxonomy จริงของ Regulation Library)",
    "3) Obligation_Register — obligation (RegLib Lv04) ติด tag Level 1/Level 2",
    "4) CRA — ประเมินราย Compliance Risk Area: I, L, QRM 4 องค์ประกอบ → Inherent / QRM / Residual / ความถี่ทดสอบ",
    "5) Annual_Plan — กิจกรรมตามแผน อ้างอิง Risk Area ID",
    "6) Issue_Tracker, KRI, BlueBook_Mapping, Approval_Log — ติดตาม รายงาน และบันทึกการอนุมัติ (human-in-the-loop)",
    "",
    "แถวพื้นเหลือง = ตัวอย่าง (EXAMPLE) ไม่ใช่ข้อมูลจริง — ลบก่อนใช้งาน; taxonomy L1/L2 เป็นตัวอย่าง ต้องแทนด้วยของ KTB",
    "ห้ามบันทึกข้อมูลส่วนบุคคลของลูกค้า; ใช้ตำแหน่งแทนชื่อบุคคล (PDPA data minimization)",
    "",
    "ข้อมูลนี้เป็นการสนับสนุนการพิจารณาเบื้องต้น มิใช่ความเห็นทางกฎหมายที่สิ้นสุด โปรดสอบทานโดยผู้รับผิดชอบและตรวจสอบกับฉบับกฎเกณฑ์ล่าสุดก่อนนำไปใช้",
]
for i, t_ in enumerate(lines, 1):
    ws.cell(row=i, column=1, value=t_)
ws["A1"].font = Font(bold=True, size=14)
ws.column_dimensions["A"].width = 130


def small(ws, r0, c0, title, headers, rows):
    ws.cell(row=r0, column=c0, value=title).font = Font(bold=True)
    for j, h in enumerate(headers):
        x = ws.cell(row=r0 + 1, column=c0 + j, value=h); x.fill, x.font, x.border = HDR, HF, B
    for i, row in enumerate(rows):
        for j, v in enumerate(row):
            x = ws.cell(row=r0 + 2 + i, column=c0 + j, value=v); x.border = B
            x.alignment = Alignment(wrap_text=True, vertical="top")


# Parameters
p = wb.create_sheet("Parameters")
# A: Inherent bands (rows 3-6)
small(p, 1, 1, "Inherent: I×L → ระดับ", ["Min I×L", "Inherent level", "Label"],
      [[1, 1, "Low"], [5, 2, "Medium"], [10, 3, "High"], [15, 4, "Very High"]])
# E: QRM component scale (rows 3-6)
small(p, 1, 5, "QRM component score", ["Score", "Meaning"],
      [[4, "Strong — ครบถ้วน มีประสิทธิผล ไม่พบข้อบกพร่องที่มีนัยสำคัญ"],
       [3, "Satisfactory — เพียงพอ ข้อบกพร่องเล็กน้อยแก้ไขในกระบวนการปกติ"],
       [2, "Insufficient — มีช่องว่างที่ต้องแก้ไขและติดตาม"],
       [1, "Weak — ขาดหรือไม่มีประสิทธิผล ต้องแก้ไขเร่งด่วน"]])
# H: QRM rating from average (rows 3-6, ascending)
small(p, 1, 8, "QRM rating → credit (ลบออกจาก Inherent level)", ["Min avg", "QRM rating", "QRM credit"],
      [[1, "Weak", 0], [1.5, "Insufficient", 0], [2.5, "Satisfactory", 1], [3.5, "Strong", 2]])
# L: Residual level → frequency (rows 3-6)
small(p, 1, 12, "Residual level → Annual Program", ["Residual level", "Label", "Testing frequency", "Tests / year", "Risk acceptance by"],
      [[1, "Low", "Desk review ทุก 2–3 ปี + KRI", 0.5, "หัวหน้าสายงาน"],
       [2, "Medium", "ปีละ 1 ครั้ง", 1, "Compliance Committee"],
       [3, "High", "ทุก 6 เดือน", 2, "CCO + คณะกรรมการชุดย่อย"],
       [4, "Very High", "รายไตรมาส", 4, "Board / คณะกรรมการชุดย่อย"]])
# R: Issue SLA (rows 3-6)  -> keep columns O-Q semantics moved to R-T
small(p, 1, 18, "Issue SLA (days)", ["Severity", "SLA days", "Escalate to"],
      [["Critical", 30, "CCO ≤24h + Committee"], ["High", 60, "CCO"],
       ["Medium", 90, "Compliance Committee"], ["Low", 180, "หัวหน้าสายงาน"]])
p["A9"] = "Rules"; p["A9"].font = Font(bold=True)
rules = [
    "R1 Residual level = MAX(1, Inherent level − QRM credit) → QRM ลดระดับได้ไม่เกิน 2 ขั้น (Very High + Strong = Medium ไม่ใช่ Low)",
    "R2 ถ้ามีองค์ประกอบ QRM ใดได้ 1 (Weak) → QRM rating สูงสุดได้แค่ Insufficient",
    "R3 QRM = Weak → Residual = Inherent และต้องมี remediation plan (บันทึกใน Issue_Tracker)",
    "R4 Impact = 5 → ทดสอบอย่างน้อยปีละ 1 ครั้งเสมอ แม้ Residual = Low",
    "ค่าทั้งหมดเป็นค่าเสนอเบื้องต้นตามแนวปฏิบัติสากล — ต้องได้รับอนุมัติจากผู้มีอำนาจและสอดคล้องกับ Blue Book ก่อนใช้",
]
for i, r_ in enumerate(rules, 10):
    p.cell(row=i, column=1, value=r_)
p["A16"] = "Regulators"; p["A16"].font = Font(bold=True)
for i, rg in enumerate(REGS, 17):
    p.cell(row=i, column=1, value=rg)
for col, w in zip("ABCDEFGHIJKLMNOPQRST", [12, 14, 12, 3, 8, 56, 3, 10, 14, 11, 3, 13, 11, 28, 11, 24, 3, 10, 10, 24]):
    p.column_dimensions[col].width = w

# Taxonomy (EXAMPLE)
tx = wb.create_sheet("Risk_Area_Taxonomy")
tax = [
    ["RA-01", "Financial Crime", "AML/CFT", "AMLO, BOT"],
    ["RA-02", "Financial Crime", "Sanctions / Proliferation Financing", "AMLO"],
    ["RA-03", "Financial Crime", "Anti-Bribery & Corruption", "NACC"],
    ["RA-04", "Customer & Market Conduct", "Market Conduct / Fair Sales", "BOT, SEC, OIC"],
    ["RA-05", "Customer & Market Conduct", "Personal Data Protection", "PDPC"],
    ["RA-06", "Customer & Market Conduct", "Credit Information", "Credit Info Committee"],
    ["RA-07", "Customer & Market Conduct", "Consumer Protection", "OCPB, BOT"],
    ["RA-08", "Technology & Digital", "IT Risk & Cybersecurity", "BOT, NCSA"],
    ["RA-09", "Technology & Digital", "Electronic Transactions & Digital ID", "ETDA, MDES"],
    ["RA-10", "Technology & Digital", "AI Governance", "BOT"],
    ["RA-11", "Prudential & Reporting", "Regulatory Reporting", "BOT"],
    ["RA-12", "Tax", "Tax Compliance", "RD, FPO"],
]
table(tx, ["Risk Area ID", "Level 1 — Compliance Group", "Level 2 — Compliance Risk Area", "Main regulators"], tax, [12, 30, 40, 26])
for r in range(2, 2 + len(tax)):
    for cc in range(1, 5):
        tx.cell(row=r, column=cc).fill = EX
tx.cell(row=2 + len(tax) + 1, column=1, value="ตัวอย่าง taxonomy — แทนด้วยรายการ Level 1/Level 2 จริงจาก Regulation Library ของ KTB (CRA Owner)")

# Obligation Register (RegLib Lv04 roll-up)
o = wb.create_sheet("Obligation_Register")
ob_rows = [
    ["OBL-PDPC-0001", "RA-05", "PDPC", "พ.ร.บ.คุ้มครองข้อมูลส่วนบุคคล พ.ศ. 2562 ม.37(4)", "แจ้งเหตุละเมิดข้อมูลส่วนบุคคลต่อ สคส. ภายใน 72 ชม.", "ต้องตรวจสอบ", "แจ้งเหตุการณ์", "Data Protection Office"],
    ["OBL-AMLO-0001", "RA-01", "AMLO", "พ.ร.บ.ป้องกันและปราบปรามการฟอกเงิน พ.ศ. 2542 (มาตราต้องตรวจสอบ)", "รายงานธุรกรรมที่ต้องรายงาน/ธุรกรรมสงสัย", "ต้องตรวจสอบ", "รายงานตามกำหนด", "Branch Network / Ops"],
    ["OBL-AMLO-0002", "RA-01", "AMLO", "ต้องตรวจสอบ", "CDD/KYC ลูกค้าก่อนสร้างความสัมพันธ์", "ต้องตรวจสอบ", "ปฏิบัติต่อเนื่อง", "Retail Banking"],
    ["OBL-BOT-0001", "RA-04", "BOT", "ประกาศ ธปท. ด้าน Market Conduct (เลขที่ต้องตรวจสอบ)", "การเสนอขายผลิตภัณฑ์อย่างเป็นธรรม", "ต้องตรวจสอบ", "ปฏิบัติต่อเนื่อง", "Retail Banking"],
    ["OBL-BOT-0002", "RA-10", "BOT", "แนวนโยบาย ธปท. การบริหารความเสี่ยงการใช้ AI (12 ก.ย. 2568)", "กำกับการใช้ AI: HITL, explainability", "ต้องตรวจสอบ", "ปฏิบัติต่อเนื่อง", "Digital Banking"],
    ["OBL-NCSA-0001", "RA-08", "NCSA", "พ.ร.บ.การรักษาความมั่นคงปลอดภัยไซเบอร์ พ.ศ. 2562", "รายงานภัยคุกคามไซเบอร์ (CII)", "ต้องตรวจสอบ", "แจ้งเหตุการณ์", "IT Security"],
]
table(o, ["Obligation ID (RegLib Lv04)", "Risk Area ID", "Regulator", "Source regulation (no./section)", "Requirement summary",
          "Blue Book ref", "Obligation type", "Owner (1st Line role)", "Level 1 (auto)", "Level 2 (auto)"], ob_rows,
      [18, 11, 11, 40, 40, 14, 16, 22, 24, 30])
for r in range(2, 502):
    if r - 2 < len(ob_rows):
        for cc in range(1, 9):
            o.cell(row=r, column=cc).fill = EX
    o.cell(row=r, column=9, value=f'=IF(B{r}="","",IFERROR(VLOOKUP(B{r},Risk_Area_Taxonomy!$A$2:$C$200,2,FALSE),"ID not found"))')
    o.cell(row=r, column=10, value=f'=IF(B{r}="","",IFERROR(VLOOKUP(B{r},Risk_Area_Taxonomy!$A$2:$C$200,3,FALSE),"ID not found"))')
dv = DataValidation(type="list", formula1="=Parameters!$A$17:$A$30", allow_blank=True)
o.add_data_validation(dv); dv.add("C2:C500")
dv = DataValidation(type="list", formula1="=Risk_Area_Taxonomy!$A$2:$A$200", allow_blank=True)
o.add_data_validation(dv); dv.add("B2:B500")

# CRA — one row per Compliance Risk Area
c = wb.create_sheet("CRA")
hdr = ["Risk Area ID", "Level 1 (auto)", "Level 2 — Compliance Risk Area (auto)", "No. of obligations (auto)",
       "Impact (1-5)", "Likelihood (1-5)", "Inherent score I×L", "Inherent level", "Inherent label",
       "QRM: Board & Mgmt oversight (1-4)", "QRM: Policies & procedures (1-4)", "QRM: Monitoring & MIS (1-4)", "QRM: Internal controls (1-4)",
       "QRM avg", "QRM rating", "QRM credit", "Residual level", "Residual label", "Direction (↑ → ↓)",
       "Testing frequency", "Tests/yr", "Flags", "Rationale & evidence (required)", "Assessed by (role)", "Approved by (role)", "Approval date"]
samples = [["RA-01", 5, 4, 3, 3, 3, 2, "↑"], ["RA-05", 5, 4, 3, 2, 2, 2, "↑"], ["RA-04", 4, 3, 3, 3, 3, 3, "→"],
           ["RA-10", 4, 3, 4, 3, 1, 3, "↑"], ["RA-08", 5, 2, 4, 4, 4, 4, "→"], ["RA-12", 3, 2, 3, 3, 3, 3, "→"]]
table(c, hdr, [], [11, 22, 30, 11, 9, 10, 10, 9, 11, 13, 13, 13, 13, 8, 13, 8, 9, 11, 10, 26, 8, 30, 36, 16, 16, 12])
for i in range(2, 102):
    if i - 2 < len(samples):
        s = samples[i - 2]
        vals = {1: s[0], 5: s[1], 6: s[2], 10: s[3], 11: s[4], 12: s[5], 13: s[6], 19: s[7],
                23: "ตัวอย่าง — ระบุเหตุผล หลักฐาน และผลทดสอบล่าสุด"}
        for col, v in vals.items():
            c.cell(row=i, column=col, value=v).fill = EX
    c.cell(row=i, column=2, value=f'=IF(A{i}="","",IFERROR(VLOOKUP(A{i},Risk_Area_Taxonomy!$A$2:$C$200,2,FALSE),"ID not found"))')
    c.cell(row=i, column=3, value=f'=IF(A{i}="","",IFERROR(VLOOKUP(A{i},Risk_Area_Taxonomy!$A$2:$C$200,3,FALSE),"ID not found"))')
    c.cell(row=i, column=4, value=f'=IF(A{i}="","",COUNTIF(Obligation_Register!$B$2:$B$500,A{i}))')
    c.cell(row=i, column=7, value=f'=IF(OR(E{i}="",F{i}=""),"",E{i}*F{i})')
    c.cell(row=i, column=8, value=f'=IF(G{i}="","",VLOOKUP(G{i},Parameters!$A$3:$C$6,2,TRUE))')
    c.cell(row=i, column=9, value=f'=IF(H{i}="","",VLOOKUP(H{i},Parameters!$B$3:$C$6,2,FALSE))')
    c.cell(row=i, column=14, value=f'=IF(COUNT(J{i}:M{i})<4,"",AVERAGE(J{i}:M{i}))')
    c.cell(row=i, column=14).number_format = "0.00"
    c.cell(row=i, column=15, value=f'=IF(N{i}="","",IF(AND(MIN(J{i}:M{i})=1,N{i}>=2.5),"Insufficient",VLOOKUP(N{i},Parameters!$H$3:$J$6,2,TRUE)))')
    c.cell(row=i, column=16, value=f'=IF(O{i}="","",VLOOKUP(O{i},Parameters!$I$3:$J$6,2,FALSE))')
    c.cell(row=i, column=17, value=f'=IF(OR(H{i}="",P{i}=""),"",MAX(1,H{i}-P{i}))')
    c.cell(row=i, column=18, value=f'=IF(Q{i}="","",VLOOKUP(Q{i},Parameters!$L$3:$P$6,2,FALSE))')
    c.cell(row=i, column=20, value=f'=IF(Q{i}="","",IF(AND(E{i}=5,Q{i}=1),"ปีละ 1 ครั้ง (R4 override)",VLOOKUP(Q{i},Parameters!$L$3:$P$6,3,FALSE)))')
    c.cell(row=i, column=21, value=f'=IF(Q{i}="","",IF(AND(E{i}=5,Q{i}=1),1,VLOOKUP(Q{i},Parameters!$L$3:$P$6,4,FALSE)))')
    c.cell(row=i, column=22, value=f'=IF(Q{i}="","",TRIM(IF(O{i}="Weak","R3 remediation plan required; ","")&IF(AND(MIN(J{i}:M{i})=1,N{i}>=2.5),"R2 weak component cap; ","")&IF(AND(E{i}=5,Q{i}=1),"R4 Impact-5 override","")))')
for rng, lo, hi in [("E2:F101", 1, 5), ("J2:M101", 1, 4)]:
    d = DataValidation(type="whole", operator="between", formula1=str(lo), formula2=str(hi), allow_blank=True,
                       showErrorMessage=True, error=f"ใส่ค่า {lo}-{hi}")
    c.add_data_validation(d); d.add(rng)
d = DataValidation(type="list", formula1="=Risk_Area_Taxonomy!$A$2:$A$200", allow_blank=True); c.add_data_validation(d); d.add("A2:A101")
d = DataValidation(type="list", formula1='"↑,→,↓"', allow_blank=True); c.add_data_validation(d); d.add("S2:S101")
for rng in ("I2:I101", "R2:R101"):
    for txt, fill in [("Very High", RED), ("High", ORG), ("Medium", YEL), ("Low", GRN)]:
        c.conditional_formatting.add(rng, CellIsRule(operator="equal", formula=[f'"{txt}"'], fill=fill))
for txt, fill in [("Weak", RED), ("Insufficient", ORG), ("Satisfactory", YEL), ("Strong", GRN)]:
    c.conditional_formatting.add("O2:O101", CellIsRule(operator="equal", formula=[f'"{txt}"'], fill=fill))
c.freeze_panes = "D2"
# Annual plan
a = wb.create_sheet("Annual_Plan")
acts = [["ACT-001", "RA-05", "Monitoring & Testing", "ทดสอบกระบวนการแจ้งเหตุละเมิดข้อมูล", "x", "x", "x", "x", 20, "DBR – Privacy", "Not started"],
        ["ACT-002", "RA-01", "Monitoring & Testing", "ทดสอบการรายงานธุรกรรม AMLO (sample)", "x", "", "x", "", 15, "Financial Crime Compliance", "In progress"],
        ["ACT-003", "", "Regulatory Change", "Impact analysis กฎใหม่ทั้งปี", "x", "x", "x", "x", 60, "DBR", "In progress"],
        ["ACT-004", "", "Training", "e-learning compliance ประจำปี", "", "x", "", "", 10, "DBR", "Not started"],
        ["ACT-005", "RA-10", "Compliance Review", "ทบทวนการกำกับ AI ตามแนวนโยบาย ธปท.", "", "", "x", "", 15, "DBR", "Not started"]]
table(a, ["Activity ID", "Risk Area ID", "Component", "Description", "Q1", "Q2", "Q3", "Q4", "Man-days", "Owner (role)", "Status", "Residual level (from CRA)", "Actual completion date", "Remark"],
      acts, [11, 10, 20, 42, 5, 5, 5, 5, 9, 24, 13, 16, 14, 30])
for i in range(2, 202):
    if i - 2 < len(acts):
        for j in range(1, 12):
            a.cell(row=i, column=j).fill = EX
    a.cell(row=i, column=12, value=f'=IF(B{i}="","",IFERROR(VLOOKUP(B{i},CRA!$A$2:$R$101,18,FALSE),"Risk Area not assessed"))')
d = DataValidation(type="list", formula1='"Regulatory Change,Advisory,Monitoring & Testing,Compliance Review,Training,Regulatory Reporting,Issue Management"', allow_blank=True)
a.add_data_validation(d); d.add("C2:C201")
d = DataValidation(type="list", formula1='"Not started,In progress,Completed,Deferred (approved),Cancelled (approved)"', allow_blank=True)
a.add_data_validation(d); d.add("K2:K201")
a["P1"] = "Plan completion %"; a["P1"].font = Font(bold=True)
a["P2"] = '=IFERROR(COUNTIF(K2:K201,"Completed")/COUNTA(A2:A201),0)'; a["P2"].number_format = "0%"
a["Q1"] = "Total man-days"; a["Q1"].font = Font(bold=True); a["Q2"] = "=SUM(I2:I201)"

# Issue tracker
t = wb.create_sheet("Issue_Tracker")
iss = [["ISS-001", "ACT-002", "เอกสารประกอบรายงานธุรกรรมไม่ครบ 3 จาก 50 ตัวอย่าง", "Medium", "2026-10-01", "Branch Network", "", "Open"],
       ["ISS-002", "ACT-001", "ไม่มี playbook แจ้งเหตุนอกเวลาทำการ", "High", "2026-09-15", "Data Protection Office", "", "Open"]]
table(t, ["Issue ID", "Source activity", "Description", "Severity", "Date identified", "Owner (role)", "Date closed (after 2nd Line validation)", "Status", "SLA days", "Due date", "Overdue?", "Escalate to"],
      [], [10, 12, 44, 10, 14, 22, 18, 10, 9, 12, 10, 26])
from datetime import date
for i in range(2, 202):
    if i - 2 < len(iss):
        row = iss[i - 2]
        for j, v in enumerate(row, 1):
            if j == 5:
                v = date.fromisoformat(v)
            t.cell(row=i, column=j, value=v).fill = EX
    t.cell(row=i, column=5).number_format = "yyyy-mm-dd"
    t.cell(row=i, column=7).number_format = "yyyy-mm-dd"
    t.cell(row=i, column=9, value=f'=IF(D{i}="","",VLOOKUP(D{i},Parameters!$R$3:$T$6,2,FALSE))')
    t.cell(row=i, column=10, value=f'=IF(OR(E{i}="",I{i}=""),"",E{i}+I{i})')
    t.cell(row=i, column=10).number_format = "yyyy-mm-dd"
    t.cell(row=i, column=11, value=f'=IF(J{i}="","",IF(AND(H{i}<>"Closed",TODAY()>J{i}),"OVERDUE",IF(AND(H{i}="Closed",G{i}>J{i}),"Closed late","OK")))')
    t.cell(row=i, column=12, value=f'=IF(D{i}="","",VLOOKUP(D{i},Parameters!$R$3:$T$6,3,FALSE))')
d = DataValidation(type="list", formula1='"Critical,High,Medium,Low"', allow_blank=True); t.add_data_validation(d); d.add("D2:D201")
d = DataValidation(type="list", formula1='"Open,Remediation done – pending validation,Closed,Risk accepted (approved)"', allow_blank=True); t.add_data_validation(d); d.add("H2:H201")
t.conditional_formatting.add("K2:K201", CellIsRule(operator="equal", formula=['"OVERDUE"'], fill=RED))

# KRI
k = wb.create_sheet("KRI")
kris = [["% กิจกรรมในแผนเสร็จตามกำหนด", "KPI", "Higher better", 0.90, 0.75, "=Annual_Plan!P2"],
        ["ประเด็น High+ ที่เกิน SLA", "KRI", "Lower better", 0, 2, '=COUNTIFS(Issue_Tracker!K2:K201,"OVERDUE",Issue_Tracker!D2:D201,"High")+COUNTIFS(Issue_Tracker!K2:K201,"OVERDUE",Issue_Tracker!D2:D201,"Critical")'],
        ["กฎใหม่ที่ทำ impact analysis ไม่ทัน SLA", "KRI", "Lower better", 0, 1, None],
        ["Regulatory breach ที่ต้องรายงาน (ต่อไตรมาส)", "KRI", "Lower better", 0, 1, None],
        ["รายงานต่อ regulator ส่งล่าช้า/ผิดพลาด", "KRI", "Lower better", 0, 1, None],
        ["อัตราผ่านการอบรมภาคบังคับ", "KPI", "Higher better", 0.98, 0.90, None]]
table(k, ["Indicator", "Type", "Direction", "Green threshold", "Amber threshold (Red beyond)", "Actual (current quarter)", "RAG"],
      [r[:5] + [r[5]] for r in kris], [44, 8, 14, 14, 22, 20, 10])
for i in range(2, 2 + len(kris)):
    k.cell(row=i, column=7, value=f'=IF(F{i}="","",IF(C{i}="Higher better",IF(F{i}>=D{i},"Green",IF(F{i}>=E{i},"Amber","Red")),IF(F{i}<=D{i},"Green",IF(F{i}<=E{i},"Amber","Red"))))')
for txt, fill in [("Red", RED), ("Amber", YEL), ("Green", GRN)]:
    k.conditional_formatting.add("G2:G20", CellIsRule(operator="equal", formula=[f'"{txt}"'], fill=fill))

# Blue Book mapping
m = wb.create_sheet("BlueBook_Mapping")
comp = ["บทบาท Board/คณะกรรมการ", "Compliance universe / register", "เกณฑ์คะแนน L/I/Control", "ความถี่ทดสอบตาม residual",
        "ปฏิทินและการอนุมัติแผน", "KRI/KPI และรายงาน", "SLA แก้ไขและ escalation", "การใช้ AI และ audit trail"]
table(m, ["Component", "Design doc section", "Blue Book chapter/clause", "Status", "Gap found", "Action", "Reviewer (role)"],
      [[x, i + 2, "ต้องตรวจสอบ", "รอเนื้อหา", "", "", ""] for i, x in enumerate(comp)], [32, 12, 24, 14, 36, 30, 18])
d = DataValidation(type="list", formula1='"รอเนื้อหา,Aligned,Partial,Gap"', allow_blank=True); m.add_data_validation(d); d.add("D2:D100")

# Approval log
l = wb.create_sheet("Approval_Log")
table(l, ["Log ID", "Object (CRA/Plan/Issue ID)", "Action", "Requested by (role)", "Approved by (role)", "Request timestamp", "Decision timestamp", "Decision", "Before value", "After value", "Rationale", "AI-assisted? (Y/N)"],
      [], [9, 22, 18, 20, 20, 19, 19, 12, 20, 20, 36, 12])
d = DataValidation(type="list", formula1='"Approved,Rejected,Returned for revision"', allow_blank=True); l.add_data_validation(d); d.add("H2:H1000")
for col in "FG":
    for i in range(2, 1001):
        l[f"{col}{i}"].number_format = "yyyy-mm-dd hh:mm"

wb.save(OUT)
print("saved", OUT)
