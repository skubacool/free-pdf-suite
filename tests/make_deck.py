"""A made-up PowerPoint file with the things people use: Thai text, bullets, a table, shapes, a group, a picture and charts."""
import io, sys
from pptx import Presentation
from pptx.chart.data import CategoryChartData
from pptx.dml.color import RGBColor
from pptx.enum.chart import XL_CHART_TYPE as C, XL_LEGEND_POSITION as LP
from pptx.enum.dml import MSO_THEME_COLOR as TC
from pptx.enum.shapes import MSO_SHAPE as S, MSO_CONNECTOR as K
from pptx.enum.text import PP_ALIGN as A, MSO_ANCHOR as V
from pptx.util import Cm, Pt
from PIL import Image, ImageDraw
def make(path):
    p = Presentation(); p.slide_width, p.slide_height = Cm(33.867), Cm(19.05)
    sl = p.slides.add_slide(p.slide_layouts[0]); sl.shapes.title.text = 'รายงานผลประจำปี 2569'; sl.placeholders[1].text = 'Annual results\nฝ่ายขายและการตลาด'
    for n, sh in enumerate(sl.placeholders): sh.left, sh.width, sh.top, sh.height = Cm(3), Cm(27.8), Cm(5 + n * 5), Cm(4)
    sl.background.fill.solid(); sl.background.fill.fore_color.rgb = RGBColor(0xE8, 0xF0, 0xFB)
    sl = p.slides.add_slide(p.slide_layouts[1]); sl.shapes.title.text = 'Highlights ไฮไลต์'
    for n, sh in enumerate(sl.placeholders): sh.left, sh.width, sh.top, sh.height = Cm(1.7), Cm(30.4), Cm(1 + n * 3.6), Cm(3 if n == 0 else 13)
    tf = sl.placeholders[1].text_frame; tf.text = 'Sales grew in every region'
    for t, l in (('ยอดขายภาคเหนือเติบโตมากที่สุดจากลูกค้าโรงงานและโรงแรมขนาดกลางที่เปลี่ยนมาใช้บริการรายปีแทนการซื้อครั้งเดียว', 1), ('Second level detail', 1), ('Costs stayed flat', 0), ('ค่าใช้จ่ายคงที่', 0)):
        q = tf.add_paragraph(); q.text = t; q.level = l
    q = tf.add_paragraph(); r = q.add_run(); r.text = 'Bold red '; r.font.bold = True; r.font.color.rgb = RGBColor(200, 0, 0); r = q.add_run(); r.text = 'and italic underlined'; r.font.italic = True; r.font.underline = True
    blank = p.slide_layouts[6]; sl = p.slides.add_slide(blank); t = sl.shapes.add_table(4, 3, Cm(2), Cm(2), Cm(20), Cm(6)).table
    for i, row in enumerate((('Region ภาค', 'Sales ยอดขาย', 'Change'), ('เหนือ', '1,250,000', '+12%'), ('ใต้', '980,000', '+4%'), ('อีสาน', '1,105,000', '+7%'))):
        for j, v in enumerate(row): t.cell(i, j).text = v; t.cell(i, j).text_frame.paragraphs[0].alignment = A.LEFT if j == 0 else A.RIGHT
    for i, (k, c) in enumerate(((S.ROUNDED_RECTANGLE, TC.ACCENT_1), (S.OVAL, TC.ACCENT_2), (S.RIGHT_ARROW, TC.ACCENT_3), (S.CHEVRON, TC.ACCENT_4), (S.DIAMOND, TC.ACCENT_6))):
        x = sl.shapes.add_shape(k, Cm(2 + i * 6), Cm(10.5), Cm(5), Cm(3)); x.fill.solid(); x.fill.fore_color.theme_color = c; x.text_frame.text = ['Plan', 'วางแผน', 'Do', 'ทำ', 'Check'][i]; x.text_frame.vertical_anchor = V.MIDDLE
    x.rotation = 15; g = sl.shapes.add_group_shape(); a = g.shapes.add_shape(S.RECTANGLE, Cm(24), Cm(2), Cm(3), Cm(2)); a.text_frame.text = 'A'; b = g.shapes.add_shape(S.ISOSCELES_TRIANGLE, Cm(28), Cm(2), Cm(3), Cm(2)); g.left, g.top, g.width, g.height = Cm(23.5), Cm(4), Cm(8.5), Cm(3)
    c = sl.shapes.add_connector(K.STRAIGHT, Cm(2), Cm(15.5), Cm(20), Cm(17)); c.line.width = Pt(3); c.line.color.rgb = RGBColor(200, 0, 0)
    im = Image.new('RGB', (600, 400), '#2F7D4F'); d = ImageDraw.Draw(im); d.ellipse((200, 100, 400, 300), fill='#FFD34D'); f = io.BytesIO(); im.save(f, 'PNG'); f.seek(0); pc = sl.shapes.add_picture(f, Cm(24), Cm(14.2), Cm(6)); pc.crop_left = 0.2
    sl = p.slides.add_slide(blank); cd = CategoryChartData(); cd.categories = ['ไตรมาส 1', 'ไตรมาส 2', 'ไตรมาส 3', 'ไตรมาส 4']; cd.add_series('North', (12, 19, 15, 24)); cd.add_series('South', (9, 11, 17, 14))
    for i, k in enumerate((C.COLUMN_CLUSTERED, C.LINE, C.BAR_STACKED)):
        ch = sl.shapes.add_chart(k, Cm(1 + (i % 2) * 16), Cm(0.7 + (i // 2) * 9), Cm(15), Cm(8.6), cd).chart; ch.has_legend = True; ch.legend.position = LP.BOTTOM; ch.legend.include_in_layout = False; ch.font.size = Pt(11)
    cd = CategoryChartData(); cd.categories = ['Rent', 'Staff', 'Travel']; cd.add_series('Costs', (30, 55, 15)); ch = sl.shapes.add_chart(C.PIE, Cm(17), Cm(9.7), Cm(15), Cm(8.6), cd).chart; ch.has_legend = True; ch.legend.position = LP.BOTTOM; ch.font.size = Pt(11)
    p.slides.add_slide(p.slide_layouts[5]).shapes.title.text = 'Hidden slide'; p.slides[4]._element.set('show', '0'); p.save(path)
if __name__ == '__main__': make(sys.argv[1])
