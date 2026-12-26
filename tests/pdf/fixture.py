"""Generate a local-only PDF for the reader smoke test. No user documents are read."""
import argparse
import io
import sys
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.colors import HexColor
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.cidfonts import UnicodeCIDFont

def build(n):
    out=io.BytesIO()
    pdf=Canvas(out, pagesize=(612,792), invariant=True)
    pdf.setTitle("PaperLume reader fixture")
    pdf.setAuthor("PaperLume UI tests")
    pdfmetrics.registerFont(UnicodeCIDFont("STSong-Light"))
    for page in range(1, n+1):
        pdf.setPageSize((792,612) if page==4 else (612,792))
        pdf.bookmarkPage(f"p{page}")
        if page in [1,2,3,4,n]:
            pdf.addOutlineEntry(f"Section {page}",f"p{page}",level=int(page==3))
        if page == 3:
            pdf.setFillColor(HexColor("#d6cfec"))
            pdf.roundRect(40,48,532,674,12,fill=True, stroke=False)
            pdf.showPage()
            continue
        y=532 if page==4 else 716
        pdf.setFont("Helvetica-Bold",20)
        pdf.drawString(52,y,f"Annotation fixture, page {page}")
        pdf.setFont("Helvetica",12)
        pdf.drawString(52,y-34,"The first scientific paragraph contains a trans-")
        pdf.drawString(52,y-50,"lation split between lines. Test the reader.")
        pdf.drawString(52,y-66,"Here is a hypothesis about visual memory.")
        pdf.drawString(52,y-100,"The second paragraph includes a searchable phrase.")
        pdf.setFont("STSong-Light",13)
        pdf.drawString(52,y-136,"中文段落选择测试。跨页检索与论文管理。")
        pdf.setFont("Helvetica",12)
        pdf.setFillColor(HexColor("#385d9f"))
        pdf.drawString(52,y-172,"Go to the last page")
        pdf.linkAbsolute("internal", f"p{n}",(50,y-175,167,y-160),thickness=0)
        pdf.drawString(52,y-202,"Go to example.org")
        pdf.linkURL("https://example.org/",(50,y-205,167,y-190),relative=0,thickness=0)
        pdf.setFillColor(HexColor("#252337"))
        if page==2:
            for k in range(7):
                pdf.drawString(52,y-250-k*16,f"Left column body text on row {k}.")
                pdf.drawString(325,y-250-k*16,f"Right column body text on row {k}.")
        pdf.showPage()
    pdf.save()
    return out.getvalue()

if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--pages",type=int,default=100)
    args=parser.parse_args()
    if args.pages < 5:
        parser.error("at least five pages required")
    sys.stdout.buffer.write(build(args.pages))
