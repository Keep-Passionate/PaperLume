"""Build the original bundled walkthrough. No real research claims or external papers."""
from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor
from reportlab.lib.utils import simpleSplit
from pathlib import Path
path=Path(__file__).resolve().parents[1]/'web/public/sample.pdf'
c=canvas.Canvas(str(path),pagesize=(600,800),invariant=1)
c.setTitle("Reading Across Sources: A Guide to Multi-Hop Evidence")
c.setAuthor("PaperLume")
c.setSubject("A fictional example for practicing close reading, translation and annotation.")
def label(x,y,text,size=10,font='Helvetica',color='#213b39'):
    c.setFont(font,size); c.setFillColor(HexColor(color)); c.drawString(x,800-y,text)
def line(y):
    c.setStrokeColor(HexColor('#b9d2c9')); c.setLineWidth(.8); c.line(54,800-y,546,800-y)
def rect(x,y,w,h,color):
    c.setFillColor(HexColor(color)); c.roundRect(x,800-y-h,w,h,7,stroke=0,fill=1)
def para(y,t):
    for s in simpleSplit(t,'Times-Roman',13,490):
        label(55,y,s,13,'Times-Roman','#22302f')
        y+=19
    return y
def section(y,t):
    label(55,y,t,17,'Helvetica-Bold','#145e54')
def sheet(n,title):
    if n>1:c.showPage()
    c.bookmarkPage('p'+str(n)); c.addOutlineEntry(title,'p'+str(n))
    label(55,46,'P A P E R L U M E     /     R E A D I N G    L A B',9,'Helvetica-Bold','#1c7969')
    label(427,46,'ILLUSTRATIVE EXAMPLE',9,'Helvetica','#63807c')
    line(60);line(742)
    label(55,765,'Original practice document   /   All names and examples are fictional.',9,'Helvetica','#66817d')
    label(509,765,f'0{n}  /  03',10,'Helvetica-Bold')
sheet(1,'Reading Across Sources')
label(54,113,'Reading Across Sources:',32,'Times-Bold')
label(54,149,'A Guide to Multi-Hop Evidence',32,'Times-Bold')
label(55,181,'PaperLume   /   Interactive reading exercise',12,'Helvetica','#39746e')
section(232,'Abstract')
para(260,'An answer can depend on two facts that never occur in the same document. A careful reader must identify the link between them and check each source independently. This short example shows how to distinguish the evidence for an answer from a passage that merely repeats a familiar keyword.')
section(384,'1    A question with a missing link')
para(414,'Suppose a library catalogue lists a book called The Quiet Shore. A reader asks which city hosted the first exhibition by the illustrator of this book. One record identifies the illustrator. A second record lists the exhibitions. Neither record answers the full question on its own.')
rect(55,515,490,116,'#e9f4ee')
for x,t,v in [(72,'01    BOOK','The Quiet Shore'),(240,'02    ILLUSTRATOR','Mira Vale'),(407,'03    CITY','Port Ash')]:
    label(x,553,t,9,'Helvetica-Bold','#277367')
    label(x,588,v,17,'Times-Bold')
for x in (204,366):
    c.setStrokeColor(HexColor('#5a927e'));c.line(x,218,x+14,218);c.line(x+10,222,x+14,218);c.line(x+10,214,x+14,218)
label(55,653,'Figure 1.   The illustrator connects the book record to an exhibition record.',10,'Helvetica-Oblique')
para(696,'Try selecting a sentence in the abstract. Translate it, highlight the key phrase, or write a note explaining why the second record matters.')
sheet(2,'2    Inspecting each source')
section(116,'2    Inspecting each source')
para(152,'A useful note records what a passage establishes and what it leaves unresolved. The two short records below are invented so that you can test a reading workflow without sending any private material to a translation service.')
for i,(h,t) in enumerate([('Source A    /    Library catalogue','The Quiet Shore was written by Leon Reed and illustrated by Mira Vale. The first edition appeared in 2018.'),('Source B    /    Exhibition index','Mira Vale held her first solo exhibition in Port Ash in 2016. A later exhibition in Cedar Bay featured drawings from The Quiet Shore.')]):
    y=253+i*147
    rect(55,y,490,123,'#f2f6f3')
    label(74,y+30,h,12,'Helvetica-Bold','#1b725e')
    for j,s in enumerate(simpleSplit(t,'Times-Roman',13,442)):label(74,y+58+j*20,s,13,'Times-Roman')
section(581,'2.1    Check the exact wording')
para(614,'The second record specifies a first solo exhibition. It does not rule out an earlier group exhibition. If the original question simply asks about a first exhibition, the safest answer should state this limitation. Annotate the phrase that changes the scope of the claim.')
sheet(3,'3    From evidence to a note')
section(116,'3    From evidence to a note')
para(152,'A short note can preserve a surprisingly large amount of context. Start with a quotation, identify the claim it supports, then state the uncertainty that remains. Keep the page number with the quote so that the reasoning can be checked later.')
section(273,'3.1    A worked example')
rect(55,298,490,166,'#fbf3e3')
label(75,333,'Claim',11,'Helvetica-Bold','#916330')
label(75,360,'Port Ash hosted the first solo exhibition listed for Mira Vale.',13,'Times-Roman')
label(75,404,'Qualification',11,'Helvetica-Bold','#916330')
label(75,431,'The record provides no evidence about earlier group exhibitions.',13,'Times-Roman')
section(524,'3.2    Review and export')
para(556,'Use the outline to return to the example on page two. Search for the word exhibition and compare the two records. Save an annotation, then export your notes as Markdown. The quote, page reference and comment should stay together.')
para(669,'This exercise is a demonstration of a reading method. It contains no empirical findings and should not be cited as a research publication.')
c.save()
