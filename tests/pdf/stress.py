"""Create deterministic, non-personal test input. No network or file I/O."""
from io import BytesIO
import sys, random
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.utils import ImageReader
from PIL import Image

def generate():
    buf=BytesIO()
    c=Canvas(buf,pagesize=(612,792),invariant=True)
    c.setTitle("Mock dense two-column journal")
    rng=random.Random(8008)
    for page in range(1,101):
        c.bookmarkPage(f"p{page}")
        c.addOutlineEntry(f"Chapter {page}",f"p{page}")
        c.setFont("Helvetica-Bold",15)
        c.drawString(42,749,f"Test pattern {page} — two columns")
        c.setFont("Times-Roman",10)
        for x in range(55):
            y=715-12*x
            for col in [0,1]:
                column="left" if not col else "right"
                c.drawString(42+271*col,y,f"The {column} column contains row {x+1:02d} of fixed sample text {page:03d}.")
        # An intentionally hard-to-compress, unique image on each page.
        pixels=Image.frombytes("RGB",(960,560),rng.randbytes(960*560*3))
        out=BytesIO()
        pixels.save(out,format="JPEG",quality=79)
        out.seek(0)
        c.drawImage(ImageReader(out),42,8,width=525,height=65)
        c.showPage()
    c.save()
    return buf.getvalue()

if __name__=="__main__":sys.stdout.buffer.write(generate())
