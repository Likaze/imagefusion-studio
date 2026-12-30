PACKS = {
    "retroanime": {
        "title": "复古动画",
        "word": "Purple retro anime style",
        "file": "krea2_retroanime.safetensors",
        "sha256": "ca42107783d9e517c5d62cb9a9db9ab2ba4887d90e9dad97a9d1a7fe6ff14c56",
        "size": 469291992,
        "url": "https://huggingface.co/krea/Krea-2-LoRA-retroanime/resolve/23336fcff3bac43028918a2df795fbb63fdc1ff3/retroanime.safetensors"
    },
    "softwatercolor": {
        "title": "柔和水彩",
        "word": "Art Deco watercolor style",
        "file": "krea2_softwatercolor.safetensors",
        "sha256": "3805e8655f19fbcac116542685e3f78f3a642e8fbfb857b5352bb32a4b3d445a",
        "size": 469291992,
        "url": "https://huggingface.co/krea/Krea-2-LoRA-softwatercolor/resolve/12ff680b14a869b0e72f225bbdb237ad244b6a94/softwatercolor.safetensors"
    },
    "darkbrush": {
        "title": "暗调水墨",
        "word": "monochrome ink wash style",
        "file": "krea2_darkbrush.safetensors",
        "sha256": "f476ad1c0679bc6b14c815187e78a6ece43248f6d232faeccbfed0c4f37f36de",
        "size": 469291992,
        "url": "https://huggingface.co/krea/Krea-2-LoRA-darkbrush/resolve/af7645f3502694cfc9fd69b9c2dca113344df33d/darkbrush.safetensors"
    },
    "rainywindow": {
        "title": "雨窗",
        "word": "rainy window style",
        "file": "krea2_rainywindow.safetensors",
        "sha256": "7063a6f15ec6112ad3c06d79097b2a30a3ea7d9072821cb36021010d55989fe5",
        "size": 469291992,
        "url": "https://huggingface.co/krea/Krea-2-LoRA-rainywindow/resolve/b071a8c4201655dcf175e9b5f8ab66db93525747/rainywindow.safetensors"
    },
    "vintagetarot": {
        "title": "复古塔罗",
        "word": "vintage tarot style",
        "file": "krea2_vintagetarot.safetensors",
        "sha256": "8cca96c56658fb3ac5269f9ef2245bd07cbf1b7a189f517c8763470bb1385f9f",
        "size": 469291992,
        "url": "https://huggingface.co/krea/Krea-2-LoRA-vintagetarot/resolve/5fb7c2f1d6b7a8a35aca940dbe8c5c02ba85fb3f/vintagetarot.safetensors"
    },
    "sunsetblur": {
        "title": "落日柔焦",
        "word": "ethereal motion blur style",
        "file": "krea2_sunsetblur.safetensors",
        "sha256": "194abdd531ca190d32799f26ab5bab634aa5ba3f07b7a60ffb282657db8bf3a0",
        "size": 469291992,
        "url": "https://huggingface.co/krea/Krea-2-LoRA-sunsetblur/resolve/bbc39e05cb5b59f60b00d9cca027495d91f2e10a/sunsetblur.safetensors"
    },
    "neondrip": {
        "title": "霓虹抽象",
        "word": "Textured abstract style",
        "file": "krea2_neondrip.safetensors",
        "sha256": "a779c14435949eabae9ce0bface4320cad6672ef3547e8489107e3498d65e871",
        "size": 469291992,
        "url": "https://huggingface.co/krea/Krea-2-LoRA-neondrip/resolve/27b1c13a6feb68fe9abc71dc3dbc813fe6af408c/neondrip.safetensors"
    },
    "dotmatrix": {
        "title": "单色点阵",
        "word": "Monochrome stippling style",
        "file": "krea2_dotmatrix.safetensors",
        "sha256": "805aa30d863347222485b9d3ce81642dbc70a73cebc95ab57219d98b878fceec",
        "size": 469291992,
        "url": "https://huggingface.co/krea/Krea-2-LoRA-dotmatrix/resolve/47f962a5690534f99a8341d37f10ea6322a0c34a/dotmatrix.safetensors"
    },
    "kidsdrawing": {
        "title": "童趣手绘",
        "word": "naive expressive sketch style",
        "file": "krea2_kidsdrawing.safetensors",
        "sha256": "8c1d45d204aeb4e34a7d9e16a7d473917592ba0048b03f4e03e037e3578ca500",
        "size": 469291992,
        "url": "https://huggingface.co/krea/Krea-2-LoRA-kidsdrawing/resolve/0103d1c5f33d5b6d1c7226c879d5debc6d136121/kidsdrawing.safetensors"
    },
    "score": {
        "file": "anime-score.onnx",
        "size": 112193244,
        "sha256": "2ba57a7a71f57d453133e77059183cf4266aa28bce8c034f65cc658118371fef",
        "url": "https://huggingface.co/skytnt/anime-aesthetic/resolve/0b4ff361d224e5ab3722ddfc2ff6e0bf72466f6d/model.onnx"
    }
}

import json
import os
import re
import tempfile
import threading
from pathlib import Path
from install import download, room, present

COMMUNITY = {'nij': {'file': 'NIJISIS_krea2_V_2.safetensors', 'size': 457113272, 'sha256': '9ae9d31a99ec51072d4d639af6b05b3025cde1e4fbc2cc0a71d60269f27d3b82', 'url': 'https://huggingface.co/lucaszhouch/comfy-cloud-krea2-repro-20261011/resolve/c9d5e94e75ecd644feadf394ed5474b1c10a7580/NIJISIS_krea2_V_2.safetensors'}, 'master': {'file': 'krea2-masterpieces-v51.safetensors', 'size': 214750256, 'sha256': '43c97c9ebfd6f7bbd78d93e15f9b70a7b03667698fb2a9cdeef83fa84fa7d767', 'url': 'https://huggingface.co/lucaszhouch/comfy-cloud-krea2-repro-20261011/resolve/c9d5e94e75ecd644feadf394ed5474b1c10a7580/krea2-masterpieces-v51.safetensors'}}
PACKS.update(COMMUNITY)
PACKS.update({
    "darkness": {
        "family": "anime",
        "title": "暗夜光源",
        "word": "",
        "file": "sdxl_darkness_xl_v20.safetensors",
        "sha256": "34f55d21a656555efd0b1ad1fd945122b251768999d568a49e3c3ee53cea542d",
        "size": 46667768,
        "url": "https://huggingface.co/JujoHotaru/lora/resolve/9e51c3d49a291408c00f15a04d903948b819cc4d/sdxl/darkness_xl_v20.safetensors",
        "source": "https://huggingface.co/JujoHotaru/lora/blob/main/sdxl/darkness/README.md"
    },
    "facelightup": {
        "family": "anime",
        "title": "面部补光",
        "word": "",
        "file": "sdxl_facelightup_xl_v20.safetensors",
        "sha256": "dbf5519e6029612bac7f7c5e5d26c7bb0a91926b3babab859fd31a4c409f71cf",
        "size": 23496456,
        "url": "https://huggingface.co/JujoHotaru/lora/resolve/9e51c3d49a291408c00f15a04d903948b819cc4d/sdxl/facelightup_xl_v20.safetensors",
        "source": "https://huggingface.co/JujoHotaru/lora/blob/main/sdxl/facelightup/README.md"
    },
    "anti25d": {
        "family": "anime",
        "title": "平涂动画",
        "word": "",
        "file": "sdxl_anti25d_xl_v10.safetensors",
        "sha256": "c9b61c32c32a4029c4e87a742484dcba0d24201fa66f89e86a8c77f759ce3e83",
        "size": 93012288,
        "url": "https://huggingface.co/JujoHotaru/lora/resolve/9e51c3d49a291408c00f15a04d903948b819cc4d/sdxl/anti25d_xl_v10.safetensors",
        "source": "https://huggingface.co/JujoHotaru/lora/blob/main/sdxl/anti25d/README.md"
    }
})
mutex = threading.Lock()

def dest(root, key):
    folder = root if key=="score" else root/"loras"
    if folder.is_symlink() or not folder.resolve().is_relative_to(root.resolve()):
        raise ValueError("模型目录异常")
    return folder/PACKS[key]["file"]

def catalog(root):
    return {k:dict(s, ready=present(s,dest(root,k))) for k,s in PACKS.items() if k not in COMMUNITY}

def fetch(root,key):
    if key not in PACKS:
        raise ValueError("未知模型")
    with mutex:
        room(PACKS[key]["size"]+200000000)
        download(PACKS[key],dest(root,key),lambda *_:None)
    return dict(id=PACKS[key]["file"])

def receive(root,src,size,name):
    if (not re.fullmatch(r'[^<>:"/\\|?*\x00-\x1f]{1,180}\.safetensors',name)
        or name.startswith((".", " ")) or name.lower()=="krea2_style_reference.safetensors"
        or name.lower() in {p["file"].lower() for k,p in PACKS.items() if k not in COMMUNITY}
        or re.match(r'(?i)^(con|prn|aux|nul|com\d|lpt\d) *\.',name)
        or not 10<size<=4*1024**3):
        raise ValueError("请使用非保留名称的 LoRA 文件，最大 4 GiB")
    folder=dest(root,"retroanime").parent
    target=folder/name
    if target.exists() or target.is_symlink():
        raise ValueError("已存在同名文件，未覆盖")
    room(size+100000000)
    tmp=None
    try:
        with tempfile.NamedTemporaryFile(dir=folder,delete=False) as f:
            tmp=Path(f.name)
            prefix=src.read(8)
            n=int.from_bytes(prefix,"little")
            if not 1<=n<=min(size-9,16000000):
                raise ValueError("无效的 safetensors 文件")
            raw=src.read(n)
            header=json.loads(raw)
            if not isinstance(header,dict) or not any(re.search("lora|lokr|loha|hada_",k,re.I) for k in header if k!="__metadata__"):
                raise ValueError("没有识别到 LoRA 权重")
            for k,v in header.items():
                if k!="__metadata__":
                    a,b=v["data_offsets"]
                    if not 0<=a<=b<=size-8-n: raise ValueError("权重文件不完整")
            f.write(prefix+raw)
            left=size-n-8
            while left:
                part=src.read(min(left,1024**2))
                if not part: raise ValueError("导入中断")
                f.write(part)
                left-=len(part)
        if os.name=="nt": tmp.rename(target)
        else: os.link(tmp,target)
        return dict(id=name)
    finally:
        if tmp: tmp.unlink(missing_ok=True)
