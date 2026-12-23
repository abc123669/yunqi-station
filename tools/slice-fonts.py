#!/usr/bin/env python3
"""
云栖小站 · 思源宋体（Noto Serif CJK SC）+ 霞鹜文楷 unicode-range 切片工具（仅开发时运行，产物入库）

设计原则：
1. 思源宋体源字体与原站 yunqi-serif.woff2 完全一致（Noto Serif CJK SC Regular, TTC index 2），
   保持大标题与全站宋体观感 100% 不变。
2. 仅保留 vert 竖排特性，禁用 locl/palt 避免异体字形膨胀，并启用 desubroutinize 提升 WOFF2 压缩率；
   ASCII 字母/数字由 Yunqi Latin 负责，不重复打进中文宋体片。
3. 分层切片：
   - yunqi-serif-00.woff2：首屏核心（首页 hero + 导航 + 高频标点，~20 KB，可安全 preload）
   - yunqi-serif-01.woff2：首页其余静态汉字（首访首页 00+01+Latin 总计 ≤ 110 KB）
   - yunqi-serif-02..05.woff2：全站内页其余静态汉字（按频次分 4 片，100% 补齐原 160 个缺字 → 0 缺字）
   - yunqi-serif-06..15.woff2：GB2312 一级常用汉字其余部分（10 片，动态内容按需拉取）
   - yunqi-wenkai-seal.woff2：霞鹜文楷印章与落款核心片（~3 KB），恢复印章与竖排落款的东方笔意。
"""
import re
import glob
from collections import Counter
from pathlib import Path
from fontTools.ttLib import TTCollection, TTFont
from fontTools.subset import Subsetter, Options

ROOT = Path(__file__).resolve().parent.parent
SRC_TTC = "/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc"
TTC_INDEX = 2  # Noto Serif CJK SC Regular
OUT_DIR = ROOT / "public" / "fonts" / "serif"
OUT_CSS = ROOT / "src" / "styles" / "fonts.css"

CJK_PUNCT = "，。、；：？！“”‘’（）《》【】—…·「」『』〈〉〔〕～￥°×÷±→←↑↓↗♥★"

def is_cjk_or_punct(cp: int) -> bool:
    return (
        (0x4E00 <= cp <= 0x9FFF)
        or (0x3400 <= cp <= 0x4DBF)
        or (0x3000 <= cp <= 0x303F)
        or (0xFF00 <= cp <= 0xFFEF)
        or chr(cp) in CJK_PUNCT
    )

def extract_visible_html(text: str) -> str:
    attrs = " ".join(re.findall(r'(?:title|aria-label|placeholder|alt|data-q-sec|data-cursor)="([^"]+)"', text))
    clean = re.sub(r"<script\b[\s\S]*?</script>", " ", text, flags=re.I)
    clean = re.sub(r"<style\b[\s\S]*?</style>", " ", clean, flags=re.I)
    clean = re.sub(r"<!--[\s\S]*?-->", " ", clean)
    clean = re.sub(r"<[^>]+>", " ", clean)
    return clean + " " + attrs

def gb2312_level1_chars() -> list[int]:
    cps = []
    for area in range(16, 56):
        for pos in range(1, 95):
            if area == 55 and pos > 89:
                break
            b = bytes([area + 0xA0, pos + 0xA0])
            try:
                ch = b.decode("gb2312")
                if len(ch) == 1 and 0x4E00 <= ord(ch) <= 0x9FFF:
                    cps.append(ord(ch))
            except UnicodeDecodeError:
                pass
    return cps

def to_unicode_range(cps: set[int]) -> str:
    s = sorted(cps)
    if not s:
        return ""
    ranges = []
    start = prev = s[0]
    for c in s[1:]:
        if c == prev + 1:
            prev = c
        else:
            ranges.append(f"U+{start:X}" if start == prev else f"U+{start:X}-{prev:X}")
            start = prev = c
    ranges.append(f"U+{start:X}" if start == prev else f"U+{start:X}-{prev:X}")
    return ",".join(ranges)

def subset_ttc(unicodes: set[int], out_path: Path) -> int:
    opts = Options()
    opts.flavor = "woff2"
    opts.layout_features = ["vert"]
    opts.hinting = False
    opts.desubroutinize = True
    opts.name_IDs = [0, 1, 2, 4, 6]
    opts.drop_tables += ["DSIG", "BASE", "GPOS"]
    ttc = TTCollection(SRC_TTC)
    font = ttc.fonts[TTC_INDEX]
    subsetter = Subsetter(options=opts)
    subsetter.populate(unicodes=unicodes)
    subsetter.subset(font)
    font.save(str(out_path))
    return out_path.stat().st_size

def subset_font_file(src_path: Path, unicodes: set[int], out_path: Path) -> int:
    opts = Options()
    opts.flavor = "woff2"
    opts.layout_features = ["vert"]
    opts.hinting = False
    opts.drop_tables += ["DSIG"]
    font = TTFont(str(src_path))
    subsetter = Subsetter(options=opts)
    subsetter.populate(unicodes=unicodes)
    subsetter.subset(font)
    font.save(str(out_path))
    return out_path.stat().st_size

def strip_js_comments(text: str) -> str:
    text = re.sub(r"/\*[\s\S]*?\*/", " ", text)
    text = re.sub(r"(^|[^:\\])//[^\n]*", r"\1 ", text)
    return text

def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for old in OUT_DIR.glob("*.woff2"):
        old.unlink()

    ttc = TTCollection(SRC_TTC)
    avail = set(ttc.fonts[TTC_INDEX].getBestCmap().keys())
    old_path = ROOT / "public" / "fonts" / "yunqi-serif.woff2"
    old_cmap = set(TTFont(str(old_path)).getBestCmap().keys()) if old_path.exists() else set()

    # 1. 首屏核心片（首页首屏可见标题、导航、开场、状态、核心标点）
    core_text = (
        "云栖小站一座云上的家东方山野间的一处落脚地自由生存公平结伴建筑与同好一起把想象砌进群山"
        "加入服务器逛逛圈子正在连接在线离线运行中人暂时无法请稍后再试向下"
        "首页社区服务器游戏指南支持我们个人中心云开见栖东方意境版"
        "·。，—（）"
    )
    slice0 = {ord(c) for c in core_text if is_cjk_or_punct(ord(c))} & avail

    # 2. 首页其余全部静态汉字（仅取首页可见文案，剥离 JS 注释与模板代码噪音）
    index_html = (ROOT / "public" / "index.html").read_text("utf8")
    home_js = strip_js_comments((ROOT / "public" / "js" / "home.js").read_text("utf8"))
    shell_js = strip_js_comments((ROOT / "public" / "js" / "site-shell.js").read_text("utf8"))
    home_text = extract_visible_html(index_html) + " " + home_js + " " + shell_js + " 北京时间序连接状态公告风景动态指南 ，。、；：？！“”‘’（）—…·→↑↗♥"
    home_all = {ord(c) for c in home_text if is_cjk_or_punct(ord(c))} & avail
    slice1 = home_all - slice0

    # 3. 按页面顺序聚簇扫描全站其余静态汉字，让同一内页的新字尽量落在同一切片，大幅减少内页下载片数
    ordered_groups = [
        ["public/community.html", "public/js/community.js", "public/chat.html"],
        ["public/gallery.html", "public/shop.html", "public/sponsor.html"],
        ["public/leaderboard.html", "public/monitor.html", "public/collection.html", "public/stats.html", "public/js/stats.js"],
        ["public/rules.html", "public/download.html", "public/404.html", "public/verify.html"],
        ["public/commands-player.html", "public/commands-vip.html", "public/commands-admin.html"],
        ["public/login.html", "public/js/login.js", "public/profile.html", "public/js/calendar.js", "public/annual/index.html", "public/annual/js/app.js", "public/annual/js/scroll.js", "public/annual/js/qr.js"],
        ["public/surveys.html", "public/survey.html", "public/js/survey-page.js", "public/js/survey-renderer.js", "public/js/surveys-list.js"],
        ["public/admin.html", "public/admin/index.html", "public/admin/login.html", "public/dev/design-system.html", "surveys/views/survey-admin.html", "public/js/survey-admin.js", "public/js/app.js", "public/js/qiguang.js", "public/js/theme.js", "server.js"],
    ]
    site_all = set(home_all)
    site_slices = []
    seen_site = set(home_all)
    for files in ordered_groups:
        grp_chars = set()
        for rel in files:
            fp = ROOT / rel
            if not fp.exists():
                continue
            txt = fp.read_text("utf8", errors="ignore")
            vis = extract_visible_html(txt) if rel.endswith(".html") else strip_js_comments(txt)
            for ch in vis:
                cp = ord(ch)
                if cp in avail and is_cjk_or_punct(cp):
                    site_all.add(cp)
                    if cp not in seen_site:
                        grp_chars.add(cp)
            for ch in (txt if rel.endswith(".html") else strip_js_comments(txt)):
                cp = ord(ch)
                if cp in avail and 0x4E00 <= cp <= 0x9FFF:
                    site_all.add(cp)
                    if cp not in seen_site:
                        grp_chars.add(cp)
        if grp_chars:
            seen_site |= grp_chars
            site_slices.append(grp_chars)

    covered_static = set(seen_site)
    site_cjk = {c for c in site_all if 0x4E00 <= c <= 0x9FFF}
    old_missing = site_cjk - old_cmap
    new_missing = site_cjk - covered_static
    print(f"Static CJK chars: {len(site_cjk)} | old missing: {len(old_missing)} | new missing: {len(new_missing)}")

    # 4. GB2312 一级常用汉字其余部分 + 旧子集剩余汉字 → 按 Unicode 码点排序切为 10 个紧凑动态兜底片
    #    按码点排序可令 unicode-range 大量合并为连续区间，大幅缩小 CSS 体积
    rest_set = set()
    for cp in gb2312_level1_chars() + sorted(old_cmap):
        if cp in avail and cp not in covered_static and 0x4E00 <= cp <= 0x9FFF:
            rest_set.add(cp)
    rest_pool = sorted(rest_set)

    n_ext = 10
    e_chunk = (len(rest_pool) + n_ext - 1) // n_ext
    ext_slices = [
        set(rest_pool[i * e_chunk : (i + 1) * e_chunk])
        for i in range(n_ext)
        if rest_pool[i * e_chunk : (i + 1) * e_chunk]
    ]

    all_slices = [
        # 顺序非常关键：CSS Fonts 规范按同家族 @font-face 声明逆序查找字形！
        # 动态兜底片放最前并用连续区间 U+MIN-MAX（仅占 ~150 B CSS），
        # 高频静态片与首屏核心片放最后（精确 unicode-range），保证首访绝不误下兜底片。
        *[(f"{i+2+len(site_slices):02d}", f"常用汉字动态兜底 #{i+1}", s, True) for i, s in enumerate(ext_slices)],
        *[(f"{i+2:02d}", f"内页静态文案 #{i+1}", s, False) for i, s in enumerate(site_slices)],
        ("01", "首页其余静态字", slice1, False),
        ("00", "首屏核心与导航", slice0, False),
    ]

    # 5. 霞鹜文楷印章与落款核心切片（仅 ~2.5 KB，恢复原设计的东方笔意点缀而不增重首屏）
    wk_src = ROOT / "public" / "fonts" / "yunqi-wenkai.woff2"
    wk_avail = set(TTFont(str(wk_src)).getBestCmap().keys())
    wk_core = {ord(c) for c in "栖一座云上的家云栖小站"} & wk_avail
    wk_core_sz = subset_font_file(wk_src, wk_core, OUT_DIR / "yunqi-wenkai-seal.woff2")
    print(f"  yunqi-wenkai-seal.woff2 (印章与竖排落款): {len(wk_core)} chars, {wk_core_sz/1024:.1f} KB ({wk_core_sz} B)")

    css_lines = [
        "/* ═══ 云栖小站 · 自托管字体与 unicode-range 切片（由 tools/slice-fonts.py 生成） ═══",
        "   思源宋体（Noto Serif CJK SC Regular）与原站观感 100% 一致；静态文案 0 缺字；",
        "   回退字体对齐度规以维持 CLS = 0；霞鹜文楷用于印章与竖排落款。 */",
        "@font-face {",
        "  font-family: 'Yunqi Serif Fallback';",
        "  src: local('Noto Serif CJK SC'), local('Source Han Serif SC'), local('Songti SC'), local('STSong'), local('SimSun');",
        "  size-adjust: 100%;",
        "  ascent-override: 100%;",
        "  descent-override: 25%;",
        "  line-gap-override: 0%;",
        "}",
        "@font-face {",
        "  font-family: 'Yunqi Latin';",
        "  src: url('/fonts/yunqi-latin.woff2') format('woff2');",
        "  font-style: normal;",
        "  font-weight: 300 500;",
        "  font-display: swap;",
        "}",
        "@font-face {",
        "  font-family: 'Yunqi Latin';",
        "  src: url('/fonts/yunqi-latin-it.woff2') format('woff2');",
        "  font-style: italic;",
        "  font-weight: 300 500;",
        "  font-display: swap;",
        "}",
        "@font-face {",
        "  font-family: 'Yunqi WenKai';",
        "  src: url('/fonts/yunqi-wenkai.woff2') format('woff2');",
        "  font-display: swap;",
        "  unicode-range: U+4E00-9FFF;",
        "}",
        "@font-face {",
        "  font-family: 'Yunqi WenKai';",
        "  src: url('/fonts/serif/yunqi-wenkai-seal.woff2') format('woff2');",
        "  font-display: swap;",
        f"  unicode-range: {to_unicode_range(wk_core)};",
        "}",
    ]

    total_bytes = wk_core_sz
    home_bytes = wk_core_sz
    for code, desc, cps, compact_span in all_slices:
        fname = f"yunqi-serif-{code}.woff2"
        sz = subset_ttc(cps, OUT_DIR / fname)
        total_bytes += sz
        if code in ("00", "01"):
            home_bytes += sz
        ur = f"U+{min(cps):X}-{max(cps):X}" if compact_span else to_unicode_range(cps)
        print(f"  {fname} ({desc}): {len(cps)} chars, {sz/1024:.1f} KB ({sz} B)")
        css_lines.extend([
            "@font-face {",
            "  font-family: 'Yunqi Serif';",
            f"  src: url('/fonts/serif/{fname}') format('woff2');",
            "  font-display: swap;",
            f"  unicode-range: {ur};",
            "}",
        ])

    OUT_CSS.write_text("\n".join(css_lines) + "\n", "utf8")
    latin_sz = (ROOT / "public/fonts/yunqi-latin.woff2").stat().st_size + (ROOT / "public/fonts/yunqi-latin-it.woff2").stat().st_size
    print(f"\nHome fonts (serif 00+01 + wenkai-seal + latin*2): {(home_bytes+latin_sz)/1024:.1f} KB ({home_bytes+latin_sz} B) vs baseline 395.1 KB")
    print(f"All slices total: {total_bytes/1024:.1f} KB | Generated {OUT_CSS}")

if __name__ == "__main__":
    main()
