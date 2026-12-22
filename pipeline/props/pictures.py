# What is printed on the things of build_items.py, drawn with PIL (Blender's own Python has none): python pictures.py <folder>
import os, sys
from PIL import Image, ImageDraw, ImageFont

FONT = 'C:/Windows/Fonts/msyhbd.ttc'


def sticker(path):
    """The sticker of the free fruit box: printed cheaply."""
    w, h = 520, 380
    picture = Image.new('RGBA', (w, h), (222, 220, 210, 0))
    d = ImageDraw.Draw(picture)
    d.ellipse((6, 6, w - 6, h - 6), fill=(222, 220, 210, 255))
    d.ellipse((24, 22, w - 24, h - 22), outline=(38, 64, 108, 255), width=9)
    d.rectangle((40, 148, w - 40, 234), fill=(38, 64, 108, 255))
    font = lambda size: ImageFont.truetype(FONT, size)
    d.text((w / 2, 102), '行政部采购', font=font(50), fill=(38, 64, 108, 255), anchor='mm')
    d.text((w / 2, 189), '员工福利果', font=font(68), fill=(232, 230, 220, 255), anchor='mm')
    d.text((w / 2, 276), '每人限一个', font=font(50), fill=(38, 64, 108, 255), anchor='mm')
    picture.save(path)


def jammer(path):
    """The print on the front of the jammer: what it silences."""
    w, h = 680, 340
    picture = Image.new('RGBA', (w, h), (205, 207, 210, 0))
    d = ImageDraw.Draw(picture)
    font = lambda size: ImageFont.truetype(FONT, size)
    ink = (205, 207, 210, 255)
    d.text((w / 2, 88), 'NO SIGNAL', font=font(104), fill=ink, anchor='mm')
    d.line((40, 168, w - 40, 168), fill=ink, width=8)
    d.text((w / 2, 236), '2G 3G 4G 5G WiFi', font=font(66), fill=ink, anchor='mm')
    picture.save(path)


def shredder(path):
    """Beside the slot: which way the paper goes, and what must not go in."""
    w, h = 880, 250
    picture = Image.new('RGBA', (w, h), (44, 45, 48, 0))
    d = ImageDraw.Draw(picture)
    ink = (44, 45, 48, 255)
    # a sheet and an arrow down
    d.rectangle((60, 60, 160, 190), outline=ink, width=9)
    d.line((250, 60, 250, 180), fill=ink, width=10)
    d.polygon([(222, 150), (278, 150), (250, 196)], fill=ink)
    for x in (420, 610, 800):
        d.ellipse((x - 70, 55, x + 70, 195), outline=ink, width=9)
        d.line((x - 48, 173, x + 48, 77), fill=ink, width=9)
    # a hand, a tie, a paper clip under the strokes
    d.rounded_rectangle((398, 96, 442, 160), 12, outline=ink, width=7)
    d.polygon([(600, 88), (620, 88), (628, 150), (610, 172), (592, 150)], outline=ink, width=7)
    d.rounded_rectangle((784, 90, 816, 164), 15, outline=ink, width=7)
    picture.save(path)


for draw in (sticker, jammer, shredder):
    draw(os.path.join(sys.argv[1], draw.__name__ + '.png'))
