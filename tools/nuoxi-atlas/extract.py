"""从两份原始 PDF 提取画册素材。载入 pypdf、pypdfium2、Pillow 后在仓库根目录执行。"""
import hashlib
import json
import logging
import shutil
import sys
from pathlib import Path
from pypdf import PdfReader, PdfWriter
from pypdf.generic import DecodedStreamObject, NameObject
from io import BytesIO
import pypdfium2 as pdfium

ROOT = Path(__file__).resolve().parents[2]
TARGET = ROOT / "workspaces/nuoxi-atlas/dossier"
MEDIA = TARGET / "raw/media"
SOURCE = TARGET / "raw/materials"
GROUP = "诺希集团简介_v3.0.pdf"
FOOTBALL = "E001_足球_Soccer_Collection.pdf"
HASHES = {
    GROUP: "b7ebd35da7325d53c6563074d868fcf87d0a62f8866142b7232aa79b081e64a9",
    FOOTBALL: "93df76450579677201526a847602f56af0ee23e9af35279e16bf52e62fbe70fd",
}
PICTURES = {
    1: {10: "city", 21: "logo"},
    5: {49: "lobby"},
    8: {80: "active", 84: "studio", 85: "shoe"},
    9: {89: "sports"},
    10: {92: "looks", 93: "polo"},
    11: {96: "knit"},
    12: {99: "junior"},
    13: {102: "hoodies"},
    23: {131: "finishing", 132: "workshop", 133: "shishi", 134: "reception"},
    24: {138: "digital", 139: "office", 140: "sample"},
    26: {149: "dhaka", 150: "embroidery", 151: "knitting", 152: "facade"},
}
KITS = {7: "HY29916", 5: "3125FL0010-M", 4: "3156FL0373", 9: "HY30206",
        10: "3136FL4162", 11: "HY30307", 12: "HY29806"}
inventory = {}


def sha(file):
    """便于原件与提取件的后续比对。"""
    return hashlib.sha256(file.read_bytes()).hexdigest()


def record(name, source, size, anchor):
    """保留媒体路径、原图像素和 PDF 图像资源编号。"""
    inventory[source.stem] = dict(file=source.name, width=size[0], height=size[1],
                                  sha256=sha(source), verifiedSource=name + anchor)


def extract_image(reader, page, key, name, source):
    """直接提取原始 JPEG 流，带蒙版的 PDF 图像导出为透明 PNG。"""
    p = reader.pages[page-1]
    im = p["/Resources"]["/XObject"]["/" + key]
    if name == "studio":
        # 该照片在原始 PDF 中通过页面变换矩阵显示，提取时需沿用矩阵。
        # 独立渲染完整 XObject，保留坐标方向，避免带入原页的圆形裁切。
        writer = PdfWriter()
        sheet = writer.add_blank_page(width=im["/Width"], height=im["/Height"])
        sheet[NameObject("/Resources")] = p["/Resources"].clone(writer)
        stream = DecodedStreamObject()
        stream.set_data(f"q 800 0 0 -532 0 532 cm /{key} Do Q".encode())
        sheet[NameObject("/Contents")] = writer._add_object(stream)
        buffer = BytesIO()
        writer.write(buffer)
        with pdfium.PdfDocument(buffer.getvalue()) as doc:
            bitmap = doc[0].render()
            file = MEDIA / (name + ".jpg")
            bitmap.to_pil().convert("RGB").save(file, quality=94)
            record(source, file, (bitmap.width, bitmap.height), f"#p{page}@{key}")
            return
    if "/SMask" in im:
        file = MEDIA / (name + ".png")
        p.images["/" + key].image.save(file)
    else:
        assert im.get("/Filter") == "/DCTDecode"
        file = MEDIA / (name + ".jpg")
        file.write_bytes(im.get_data())
    record(source, file, (im["/Width"], im["/Height"]), f"#p{page}@{key}")


def render_styles():
    """从原始画册 PDF 的 7 页产品拼版按印刷款号提取独立图框。"""
    rects = json.loads(Path(__file__).with_name("rectangles.json").read_text())
    with pdfium.PdfDocument(SOURCE / GROUP) as doc:
        for sku, (number, rect) in rects.items():
            page = doc[number-1]
            # 原图坐标原点在左上角，画册按 2 像素/磅嵌入。
            artwork = next(obj for obj in page.get_objects(filter=[pdfium.raw.FPDF_PAGEOBJ_IMAGE])
                           if obj.get_px_size()[0] > 1080)
            x0, _, _, y1 = artwork.get_bounds()
            l, t, r, b = rect
            crop = (x0+l/2, y1-b/2, page.get_width()-x0-r/2, page.get_height()-y1+t/2)
            rendered = page.render(scale=2, crop=crop)
            file = MEDIA / (sku.lower() + ".png")
            rendered.to_pil().save(file)
            record(GROUP, file, (rendered.width, rendered.height), f"#p{number}@{sku}")
            page.close()


def main():
    """只接受与款号坐标表对应的已知原件，原件版本变化需重新标注。"""
    logging.getLogger("pypdf").setLevel(logging.ERROR)
    originals = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else ROOT / "workspaces/nuoxi-preview/dossier/raw/materials"
    if any(sha(originals / name) != expected for name, expected in HASHES.items()):
        raise ValueError("资料版本与画册坐标不符，需重新核对页码和图框")
    SOURCE.mkdir(parents=True, exist_ok=True)
    MEDIA.mkdir(parents=True, exist_ok=True)
    for name in HASHES:
        file = SOURCE / name
        if file.exists() and sha(file) != HASHES[name]:
            raise ValueError("目标原件已更新，请先核对差异")
        if not file.exists():
            shutil.copyfile(originals / name, file)
    group = PdfReader(SOURCE / GROUP)
    football = PdfReader(SOURCE / FOOTBALL)
    for page, items in PICTURES.items():
        for ref, alias in items.items():
            extract_image(group, page, "IM" + str(ref), alias, GROUP)
    for ref, sku in KITS.items():
        extract_image(football, 2, "KSPX" + str(ref), sku.lower(), FOOTBALL)
    with pdfium.PdfDocument(SOURCE / FOOTBALL) as doc:
        for i in range(2):
            doc[i].render(scale=1.5 if i else 0.6).to_pil().save(TARGET / "raw" / f"page{i}.png")
    render_styles()
    catalog = dict(documents=HASHES, pages={GROUP: len(group.pages), FOOTBALL: len(football.pages)}, images=inventory)
    (TARGET / "raw/assets.json").write_text(json.dumps(catalog, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
    print(f"{len(inventory)} images extracted")


if __name__ == "__main__":
    main()
