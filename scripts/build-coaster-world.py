#!/usr/bin/env python3
"""Rebuild the small, distributable Tidepost scans with Blender 4.5+ and Pillow."""
import argparse
import concurrent.futures
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "game/public/assets/coaster-world"
# Pin the source descriptions as well as checking every payload against Poly Haven's API.
MODELS = {
    "rock_face_01": ("b4855bc7e841a17a94332561a9b301c0", 680, "tidal-ledge"),
    "boulder_01": ("26e2eef4a1f68c9557c65cd375b21d6c", 400, "tidal-boulder"),
}
HEADERS = {"User-Agent": "Neon-Coaster-XR/1.0 (Poly Haven asset builder)"}


def get(url):
    request = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(request, timeout=60) as response:
        return response.read()


def verified_file(target, payload):
    digest = payload["md5"]
    if target.exists() and hashlib.md5(target.read_bytes()).hexdigest() == digest:
        return
    data = get(payload["url"])
    if hashlib.md5(data).hexdigest() != digest:
        raise ValueError(f"Downloaded file fails upstream checksum: {target.name}")
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)


def prepare_model(cache, source, signature):
    directory = cache / source
    entry = json.loads(get(f"https://api.polyhaven.com/files/{source}"))["gltf"]["1k"]["gltf"]
    if entry["md5"] != signature:
        raise ValueError(f"Review the changed upstream model: {source}")
    original = directory / f"{source}.gltf"
    verified_file(original, entry)
    for name, payload in entry["include"].items():
        # Normal and ORM textures are unnecessary for the two compact scenery meshes.
        if name.endswith(".bin") or "_diff_" in name:
            verified_file(directory / name, payload)
    gltf = json.loads(original.read_bytes())
    for material in gltf["materials"]:
        material.pop("normalTexture", None)
        material.pop("occlusionTexture", None)
        material["pbrMetallicRoughness"].pop("metallicRoughnessTexture", None)
    from PIL import Image
    for image in gltf["images"]:
        if "_diff_" in image["uri"]:
            with Image.open(directory / image["uri"]) as raw:
                raw.thumbnail((512, 512), Image.Resampling.LANCZOS)
                raw.convert("RGB").save(directory / "color.jpg", quality=82, optimize=True)
        image["uri"] = "color.jpg"
    (directory / "import.gltf").write_text(json.dumps(gltf))


def convert(cache):
    import bpy
    import bmesh
    from mathutils import Matrix
    for source, (_, target, name) in MODELS.items():
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=str(cache / source / "import.gltf"))
        meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
        # These source exports contain multiple resolutions. Use the most detailed source.
        obj = max(meshes, key=lambda item: len(item.data.polygons))
        obj.data.transform(obj.matrix_world.copy())
        obj.parent = None
        obj.matrix_world = Matrix.Identity(4)
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        obj.data.calc_loop_triangles()
        start = len(obj.data.loop_triangles)
        # The boulder scan splits coincident UV vertices. Weld positions while keeping
        # texture coordinates per loop so the collapse can cross the original seams.
        editable = bmesh.new()
        editable.from_mesh(obj.data)
        bmesh.ops.remove_doubles(editable, verts=list(editable.verts), dist=.00015)
        editable.to_mesh(obj.data)
        editable.free()
        modifier = obj.modifiers.new("Mobile silhouette", "DECIMATE")
        modifier.ratio = min(1, target / start)
        modifier.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=modifier.name)
        # Keep the rock lighting interpolated across coplanar scan triangles.
        for face in obj.data.polygons:
            face.use_smooth = True
        rock = bpy.data.materials.new(name)
        rock.use_nodes = True
        bsdf = rock.node_tree.nodes.get("Principled BSDF")
        bsdf.inputs["Roughness"].default_value = .91
        bsdf.inputs["Metallic"].default_value = 0
        tex = rock.node_tree.nodes.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(str(cache / source / "color.jpg"), check_existing=True)
        tex.image.name = f"{name}-albedo"
        rock.node_tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        obj.data.materials.clear()
        obj.data.materials.append(rock)
        obj.name = obj.data.name = name
        bpy.ops.export_scene.gltf(filepath=str(OUTPUT / (name+".glb")), export_format="GLB",
                                  use_selection=True, export_yup=True, export_extras=False,
                                  export_cameras=False, export_lights=False, export_animations=False)
        obj.data.calc_loop_triangles()
        if len(obj.data.loop_triangles) > target * 1.02:
            raise ValueError(f"{name} exceeds its triangle budget")
        print(f"{name}: {start} -> {len(obj.data.loop_triangles)} triangles", flush=True)


def main():
    if "--in-blender" in sys.argv:
        convert(Path(sys.argv[-1]))
        return
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, required=True)
    args = parser.parse_args()
    args.cache.mkdir(exist_ok=True, parents=True)
    OUTPUT.mkdir(exist_ok=True, parents=True)
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as workers:
        list(workers.map(lambda item: prepare_model(args.cache, item[0], item[1][0]), MODELS.items()))
    from PIL import Image, ImageOps
    maps = json.loads(get("https://api.polyhaven.com/files/sandstone_cracks"))
    texture = maps["Diffuse"]["1k"]["jpg"]
    normal = maps["nor_gl"]["1k"]["jpg"]
    if normal["md5"] != "e778ce4e2ecc6a2837800022196b4118":
        raise ValueError("Review the changed sandstone normal map")
    verified_file(args.cache / "sandstone-normal.jpg", normal)
    with Image.open(args.cache / "sandstone-normal.jpg") as raw:
        raw.thumbnail((512, 512), Image.Resampling.LANCZOS)
        raw.convert("RGB").save(OUTPUT / "sandstone-normal.webp", quality=88, method=6)
    if texture["md5"] != "94619de4f4d33ad9fe6711d3ad88ec4a":
        raise ValueError("Review the changed sandstone photograph")
    verified_file(args.cache / "sandstone.jpg", texture)
    with Image.open(args.cache / "sandstone.jpg") as raw:
        # The UV repeats at approximately 5m. Keep directional strata and weathering in the geometry.
        raw.thumbnail((512, 512), Image.Resampling.LANCZOS)
        # Warm vertex tints supply the sediment colors. Retain the field photograph's luminance variation.
        gray = ImageOps.autocontrast(ImageOps.grayscale(raw), cutoff=1).point(lambda value: round(100 + value * .59))
        gray.convert("RGB").save(OUTPUT / "sandstone-grain.webp", quality=82, method=6)
    blender = shutil.which("blender") or "/Applications/Blender.app/Contents/MacOS/Blender"
    subprocess.run([blender, "--background", "--threads", "2", "--python-exit-code", "1",
                    "--python", str(Path(__file__).resolve()), "--", "--in-blender",
                    str(args.cache.resolve())], check=True)


if __name__ == "__main__":
    main()
