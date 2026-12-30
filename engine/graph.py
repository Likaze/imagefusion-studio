"""Small, fixed ComfyUI API graphs. Values from the UI never select a checkpoint path."""

import json
import guidance
from image_limits import MAX_STYLE_REFS, target, input_size
from pathlib import Path, PureWindowsPath

PACKS = json.loads(Path(__file__).with_name("models.json").read_text(encoding="utf-8"))
KREA_PACKS = {k: {**p, "files": p["files"] + PACKS["krea"]["files"][1:]}
              for k, p in guidance.KREA_EXTRAS.items() if k != "kreaStyle"}
KREA_PACKS["kreaStyle"] = guidance.KREA_EXTRAS["kreaStyle"]
STYLE_LORA = Path(KREA_PACKS["kreaStyle"]["files"][0]["file"]).name


def weights_for(key, guide):
    if key != "krea":
        return [] if "checkpoint" in guide else PACKS[key]["files"]
    variant = guide.get("variant", "krea")
    base = PACKS["krea"] if variant == "krea" else KREA_PACKS[variant]
    return base["files"] + (KREA_PACKS["kreaStyle"]["files"] if guide.get("styleRef") else [])


SCALES = frozenset({"fast", "detail"})


# Only adjust the numerical controls supported by each native workflow.
# A profile changes values on existing nodes, never node names or filenames.
OPTIONS = {
    "anime": {"steps", "cfg", "sampler", "scheduler"},
    "krea": {"expand", "steps", "sampler", "scheduler"},
    "fast": {"filter"},
    "detail": {"color"},
}
CHOICES = {
    "sampler": ("dpmpp_2m", "euler", "euler_ancestral", "er_sde"),
    "scheduler": ("karras", "normal", "simple", "beta"),
    "filter": ("lanczos", "bicubic", "area"),
    "color": ("lab", "wavelet", "adain", "none"),
}


def validate_tuning(key, tuning, refine=False):
    if type(refine) is not bool or (refine and key != "anime"):
        raise ValueError("分块精修仅支持光辉 XL")
    allowed_fields = OPTIONS[key] | ({"match"} if refine else set())
    if not isinstance(tuning, dict) or not tuning.keys() <= allowed_fields:
        raise ValueError("工作流参数与模型不匹配，请恢复默认")
    if "expand" in tuning and type(tuning["expand"]) is not bool:
        raise ValueError("提示词增强选项无效")
    for field, allowed in CHOICES.items():
        if field in tuning and tuning[field] not in allowed:
            raise ValueError("当前工作流不支持这个参数值")
    if "steps" in tuning:
        steps = tuning["steps"]
        if type(steps) is not int or not (1 if key=="krea" else 4) <= steps <= (
            12 if refine else 10000 if key=="krea" else 40
        ):
            raise ValueError("采样步数超出可选范围")
    if "match" in tuning:
        match = tuning["match"]
        if type(match) not in (int, float) or not 0 <= match <= 1:
            raise ValueError("原图配色强度应在 0 到 1 之间")
    if "cfg" in tuning:
        cfg = tuning["cfg"]
        if type(cfg) not in (int, float) or not 1 <= cfg <= 12:
            raise ValueError("引导强度应在 1 到 12 之间")
    return tuning


def quadrants(node, run_tile, latent, side):
    """Read all four crops from one encoding. Composite in latent space, then decode once."""
    tile = side // 2 + 64
    merged = latent
    for index in range(4):
        x = (index % 2) * (side - tile)
        y = (index // 2) * (side - tile)
        crop = node("LatentCrop", samples=latent, width=tile, height=tile, x=x, y=y)
        refined = run_tile(crop, index)
        merged = node(
            "LatentComposite",
            samples_to=merged,
            samples_from=refined,
            x=x,
            y=y,
            feather=64,
        )
    return merged


def graph(key, job, image=None, *, tile_extent=None):
    nodes = {}
    areas = guidance.areas(job.get("areas"), key, job.get("refine"))
    guide = guidance.validate(job.get("guide"), key, image, job.get("refine"))
    style_ref = guide.get("styleRef", False)
    if (style_ref or guide.get("guideOnly")) and job.get("_mask"):
        raise ValueError("仅参考模式不能同时使用选区")
    refs = job.get("_refs", [])
    if (not isinstance(refs, list) or len(refs) >= MAX_STYLE_REFS or (refs and (not guidance.supports_group(key, guide) or job.get("_mask")))
            or any(not isinstance(name, str) or PureWindowsPath(name).name != name
                   or not name.endswith(".png") for name in refs)):
        raise ValueError("多图需要画风参考或 IP-Adapter，最多六张，不能同时使用选区")
    refine = job.get("refine", False)
    tuning = validate_tuning(key, job.get("tuning", {}), refine)
    if refine and (
        not image
        or job.get("_mask")
        or job.get("inputSize") != [512, 512]
        or job.get("shape") not in ([768, 768], [1024, 1024])
    ):
        raise ValueError("分块精修需要 512×512 的完整试画，输出可选 768 或 1024 方图")

    def node(typ, **inputs):
        ref = str(len(nodes) + 1)
        nodes[ref] = {"class_type": typ, "inputs": inputs}
        return [ref, 0]

    def output(ref, idx):
        return [ref[0], idx]

    def scale(img, w, h, crop="disabled"):
        return node(
            "ImageScale",
            image=img,
            upscale_method=tuning.get("filter", "lanczos"),
            width=w,
            height=h,
            crop=crop,
        )

    def sample(
        model,
        pos,
        neg,
        latent,
        steps,
        cfg,
        denoise=1.0,
        sampler="euler",
        schedule="simple",
        offset=0,
    ):
        return node(
            "KSampler",
            model=model,
            positive=pos,
            negative=neg,
            latent_image=latent,
            steps=steps,
            cfg=cfg,
            sampler_name=sampler,
            scheduler=schedule,
            denoise=denoise,
            seed=(seed + offset) % 2**53,
        )

    mask = job.get("_mask")
    if mask and (
        key not in ("anime", "krea")
        or not image
        or Path(mask).name != mask
        or "/" in mask
        or "\\" in mask
    ):
        raise ValueError("选区需要匹配的参考图")
    seed = job.get("seed")
    if type(seed) is not int or not 0 <= seed < 2**53:
        raise ValueError("种子超出范围")
    names = [Path(x["file"]).name for x in PACKS[key]["files"]]
    if key == "krea":
        names = [Path(x["file"]).name for x in weights_for(key, guide)]
    small = job.get("rescue") or job.get("compact")
    tiled = dict(
        tile_size=320 if job.get("rescue") else (384 if small else 512),
        overlap=64,
        temporal_size=64,
        temporal_overlap=8,
    )
    if image:
        src = node("LoadImage", image=image)
    if key in SCALES:
        if not image:
            raise ValueError("请先选择一张图")
        factor = job.get("scale")
        w, h = target(key, job["inputSize"], factor)
        # Tile only the VAE. Never reduce the requested canvas or the sampler resolution.
        if key == "detail" and w * h >= 3840 * 2160:
            small = True
        if key == "fast":
            model = node("UpscaleModelLoader", model_name=names[0])
            final = node("ImageUpscaleWithModel", upscale_model=model, image=src)
            if tile_extent and tile_extent != (w, h):
                final = scale(final, *tile_extent)
            elif factor != 4:
                final = scale(final, w, h)
        else:
            model = node("UNETLoader", unet_name=names[0], weight_dtype="default")
            vae = node("VAELoader", vae_name=names[1])
            resized = scale(src, w, h)
            pre = node("SeedVR2Preprocess", resized_images=resized)
            latent = (
                node("VAEEncodeTiled", pixels=pre, vae=vae, **tiled)
                if small
                else node("VAEEncode", pixels=pre, vae=vae)
            )
            pos = node("SeedVR2Conditioning", model=model, vae_conditioning=latent)
            out = sample(model, pos, output(pos, 1), latent, 1, 1.0)
            pixels = (
                node("VAEDecodeTiled", samples=out, vae=vae, **tiled)
                if small
                else node("VAEDecode", samples=out, vae=vae)
            )
            final = node(
                "SeedVR2PostProcessing",
                images=pixels,
                original_resized_images=resized,
                color_correction_method=tuning.get("color", "lab"),
            )
            # v0.50.0 post-processing rounds both axes down to an even size.
            # Restore the requested extent before joining the source alpha mask.
            if w % 2 or h % 2:
                final = scale(final, w, h)
    else:
        prompt = job["prompt"].strip()
        if not prompt or len(prompt) > 2400:
            raise ValueError("请输入 1 到 2400 字的提示词")
        w, h = input_size(job["shape"])
        if min(w, h) < 16 or w % 8 or h % 8:
            raise ValueError("宽高至少 16 px，且必须为 8 的倍数")
        if key == "krea":
            if image and not style_ref and "denoise" not in job:
                raise ValueError("请设置 Krea 重绘强度")
            if mask and list(job.get("inputSize", [])) != [w, h]:
                raise ValueError("选区和图片尺寸不一致")
        quick = key == "anime" and (w, h) == (512, 512)
        if key == "anime":
            model = node(
                "CheckpointLoaderSimple", ckpt_name=guide.get("checkpoint", names[0])
            )
            clip, vae = output(model, 1), output(model, 2)
        else:
            if job.get("lora"):
                raise ValueError("请用 LoRA 混合选择 Krea 文件")
            model = node("UNETLoader", unet_name=names[0], weight_dtype="default")
            clip = node(
                "CLIPLoader", clip_name=names[1], type="krea2", device="default"
            )
            vae = node("VAELoader", vae_name=names[2])
        if tuning.get("expand"):
            # Use the unmodified Qwen encoder and deterministic decoding across a batch.
            prompt = node("TextGenerateV2", clip=clip, max_length=512,
                          sampling_mode="off", thinking=False, use_default_template=True,
                          prompt=("Expand the following image description into one concise English "
                                  "visual prompt. Keep every named subject, exact quoted text, "
                                  "LoRA trigger word, style and composition. Add only consistent "
                                  "lighting, texture and spatial detail. Return only the prompt.\n"
                                  + prompt))
        stack = job.get("layers", [])
        if job.get("lora"):
            stack = [dict(file=job["lora"], strength=job.get("strength", 0.65))]
        if len(stack) > 64 or len({x["file"] for x in stack}) != len(stack):
            raise ValueError("每个 LoRA 只选一次，每组最多 64 项")
        for layer in stack:
            # Previews can be exported before an engine is installed. Never let an
            # absolute machine path escape through the exported LoRA name.
            relative = PureWindowsPath(layer["file"])
            if (
                relative.anchor
                or ".." in relative.parts
                or relative.suffix.lower() != ".safetensors"
            ):
                raise ValueError("请选择本地 LoRA 目录中的 safetensors 文件")
            if relative.name.lower() == STYLE_LORA:
                raise ValueError("请在 Krea 参考图下选择「画风参考」，无需手动叠加专用 LoRA")
            strength = float(layer["strength"])
            if not -2 <= strength <= 2:
                raise ValueError("LoRA 权重超出范围")
            if strength == 0:
                continue
            if key == "anime":
                model = node(
                    "LoraLoader",
                    model=model,
                    clip=clip,
                    lora_name=layer["file"],
                    strength_model=strength,
                    strength_clip=strength,
                )
                clip = output(model, 1)
            else:
                model = node(
                    "LoraLoaderModelOnly",
                    model=model,
                    lora_name=layer["file"],
                    strength_model=strength,
                )
        if style_ref:
            # Comfy-Org image_krea2_turbo_int8_image_style_reference, direct prompt.
            model = node("LoraLoaderModelOnly", model=model, lora_name=STYLE_LORA,
                         strength_model=guide["weight"])
            model = node("ModelSamplingFlux", model=model, max_shift=1.15,
                         base_shift=0.5, width=w, height=h)
            # The template encoder has three image inputs. Append further
            # independent VAE latents using Comfy's native edit-model node.
            images = [src] + [node("LoadImage", image=name) for name in refs]
            slots = {f"image{i}": im for i, im in enumerate(images[:3], 1)}
            pos = node("TextEncodeQwenImageEditPlus", clip=clip, prompt=prompt,
                       vae=vae, **slots)
            for extra in images[3:]:
                resized = node("ImageScaleToTotalPixels", image=extra,
                               upscale_method="area", megapixels=1.0, resolution_steps=8)
                encoded = node("VAEEncode", pixels=resized, vae=vae)
                pos = node("ReferenceLatent", conditioning=pos, latent=encoded)
            pos = node("FluxKontextMultiReferenceLatentMethod", conditioning=pos,
                       reference_latents_method="index_timestep_zero")
        else:
            pos = node("CLIPTextEncode", text=prompt, clip=clip)
            pos = guidance.regional(node, pos, clip, areas)
        if image and not style_ref:
            pixels = src if mask else scale(src, w, h, "center")
        if image and not style_ref and not guide.get("guideOnly"):
            latent = (
                node("VAEEncodeTiled", pixels=pixels, vae=vae, **tiled)
                if small or refine
                else node("VAEEncode", pixels=pixels, vae=vae)
            )
            if mask:
                selection = node("LoadImageMask", image=mask, channel="red")
                latent = node("SetLatentNoiseMask", samples=latent, mask=selection)
        else:
            latent = node("EmptyLatentImage", width=w, height=h, batch_size=1)
        if key == "anime":
            negative = job.get("negative", "low quality, blurry, watermark, text")
            denoise = float(job.get("denoise", 0.55))
            if (
                not 0.1 <= denoise <= 1
                or not isinstance(negative, str)
                or len(negative) > 1200
            ):
                raise ValueError("请检查重绘强度和负面词")
            neg = node("CLIPTextEncode", text=negative, clip=clip)
            if guide and image:
                # Keep the first image as the sole img2img/ControlNet source.
                # IPAdapterAdvanced accepts a batch of equally sized square crops.
                batch = None
                if refs:
                    batch = scale(src, 512, 512, "center")
                    for name in refs:
                        crop = scale(node("LoadImage", image=name), 512, 512, "center")
                        batch = node("ImageBatch", image1=batch, image2=crop)
                model, pos, neg = guidance.apply(node, guide, model, pos, neg, pixels, batch)
            if refine and denoise > 0.4:
                raise ValueError("分块精修的重绘强度最高为 40%")

            def draw(part, offset=0):
                return sample(
                    model,
                    pos,
                    neg,
                    part,
                    tuning.get("steps", 4 if refine else 12 if quick else 24),
                    tuning.get("cfg", 5.5),
                    denoise if image and not guide.get("guideOnly") else 1.0,
                    tuning.get("sampler", "dpmpp_2m"),
                    tuning.get("scheduler", "karras"),
                    offset,
                )

            out = quadrants(node, draw, latent, w) if refine else draw(latent)
        else:
            denoise = job.get("denoise", 0.55) if image and not style_ref else 1.0
            if type(denoise) not in (int, float) or not 0.1 <= denoise <= 1:
                raise ValueError("重绘强度应在 10% 到 100% 之间")
            out = sample(
                model,
                pos,
                node("ConditioningZeroOut", conditioning=pos),
                latent,
                tuning.get("steps", 8),
                1.0,
                denoise,
                tuning.get("sampler", "euler"),
                tuning.get("scheduler", "simple"),
            )
        final = node("VAEDecodeTiled", samples=out, vae=vae, **tiled)
        if refine and tuning.get("match", 0.7):
            final = node(
                "ColorTransfer",
                image_target=final,
                image_ref=pixels,
                method="mkl_lab",
                source_stats="per_frame",
                strength=tuning.get("match", 0.7),
            )
        if mask:
            # A latent mask alone would leave VAE changes outside the brush.
            final = node(
                "ImageCompositeMasked",
                destination=src,
                source=final,
                mask=selection,
                x=0,
                y=0,
                resize_source=False,
            )
    if image and key in SCALES and job.get("alpha"):
        final = node("JoinImageWithAlpha", image=final, alpha=output(src, 1))
    node("SaveImage", images=final, filename_prefix="Mica")
    return nodes
