"""Build a docsify site (markdown pages) from extracted section JSON.
usage: python3 -I build.py <json_dir> <img_dir> <site_dir>"""
import sys, os, json, re, shutil, glob
from PIL import Image

JSON_DIR, IMG_DIR, SITE = sys.argv[1:4]

SECTION_ORDER = ['Vennsa', 'Governance and Politics', 'Historical Timeline', 'Economy and Industry',
                 'Foreign Relations and Alliances', 'Military Power', 'Air Force', 'Navy',
                 'National Identity', 'Cahaya', 'Zaraya']


def slug(s):
    s = s.lower().replace('&', 'and')
    s = re.sub(r'[–—]', '-', s)
    s = re.sub(r'[^a-z0-9]+', '-', s).strip('-')
    return s or 'untitled'


MD_ESC = re.compile(r'([\\`*_\[\]<>])')


def esc(t):
    return MD_ESC.sub(r'\\\1', t)


def runs_md(runs):
    out = []
    for r in runs:
        t = r['t'].replace('\x00', '').replace('\r', '\n').replace('\x0b', '\n').replace('\u000b', '\n')
        if not t:
            continue
        lead = len(t) - len(t.lstrip())
        trail = len(t) - len(t.rstrip())
        core = t.strip()
        if not core:
            out.append(t)
            continue
        c = esc(core)
        if r.get('link'):
            c = f'[{c}]({r["link"]})'
        if r['s']:
            c = f'~~{c}~~'
        if r['b'] and r['i']:
            c = f'***{c}***'
        elif r['b']:
            c = f'**{c}**'
        elif r['i']:
            c = f'*{c}*'
        if r['u'] and not r.get('link') and not (r['b'] or r['i']):
            c = f'<u>{c}</u>'
        out.append(t[:lead] + c + (t[len(t) - trail:] if trail else ''))
    s = ''.join(out)
    s = s.replace('****', '')  # adjacent bold runs
    return s


def plain(runs):
    return ''.join(r['t'] for r in runs).replace('\x00', '')


class Ctx:
    def __init__(self, img_map, img_prefix):
        self.img_map = img_map
        self.prefix = img_prefix


def content_md(c, ctx):
    if c['type'] == 'text':
        txt = runs_md(c['runs'])
        p = plain(c['runs']).strip()
        if p and set(p) <= set('—–-_ '):
            return '---'
        # escape things that would accidentally become md syntax at line start
        lines = [l.strip() for l in txt.split('\n')]
        lines = [re.sub(r'^(#{1,6}\s|[-+]\s|\d+[.)]\s|>)', lambda m: '\\' + m.group(1), l) for l in lines]
        fixed = []
        for l in lines:
            bare = re.sub(r'</?u>|[*_~\\]', '', l).strip()
            if bare and set(bare) <= set('—–-_ ') and len(bare) >= 3:
                fixed.extend(['', '---', ''])
            else:
                fixed.append(l)
        return '\n'.join(fixed).strip()
    if c['type'] == 'image':
        if not c.get('src') or c['src'] not in ctx.img_map:
            return ''
        alt = ''
        return f'![{alt}]({ctx.prefix}{ctx.img_map[c["src"]]})'
    return ''


def el_lines(e, ctx, depth, out, ol_counter):
    body = [x for x in (content_md(c, ctx) for c in e['content']) if x is not None]
    text = '\n'.join(b for b in body if b != '')
    indent = '  ' * depth
    if e['list']:
        marker = '1.' if e['list']['kind'] == 'ol' else '-'
        lines = text.split('\n') if text else ['']
        out.append(indent + marker + ' ' + lines[0])
        sub = indent + ' ' * (len(marker) + 1)
        for l in lines[1:]:
            out.append(sub + l)
        kids = e['children']
        if kids:
            for k in kids:
                el_lines(k, ctx, depth + (2 if marker == '1.' else 1), out, ol_counter)
    else:
        if text:
            if depth:
                out.append('')
                for l in text.split('\n'):
                    out.append(indent + l if l else '')
            else:
                out.append('')
                out.extend(text.split('\n'))
                out.append('')
        else:
            out.append('')
        for k in e['children']:
            el_lines(k, ctx, depth if not k['list'] else depth, out, ol_counter)
            if not k['list']:
                pass


def page_md(page, ctx):
    out = [f'# {esc(page["title"]) or "Untitled"}', '']
    for o in page['outlines']:
        for e in o['els']:
            el_lines(e, ctx, 0, out, [0])
        out.append('')
    # tidy: collapse blank runs, ensure blank line between list and paragraphs
    res = []
    for l in out:
        l = l.rstrip()
        is_list = bool(re.match(r'^\s*(-|\d+\.)\s', l))
        if res:
            prev = res[-1]
            prev_list = bool(re.match(r'^\s*(-|\d+\.)\s', prev)) or (prev.startswith('  ') and prev.strip())
            if l and prev and prev_list != is_list and not l.startswith('  '):
                res.append('')
        if l == '' and res and res[-1] == '':
            continue
        res.append(l)
    md = '\n'.join(res).strip() + '\n'
    md = re.sub(r'(\n---\n)(\n?---\n)+', r'\1', md)
    return md


def page_text(page):
    def w(e):
        s = ''.join(plain(c['runs']) for c in e['content'] if c['type'] == 'text')
        return s + ''.join(w(k) for k in e['children'])
    return ''.join(w(e) for o in page['outlines'] for e in o['els']).strip()


def has_body(page):
    return bool(page_text(page)) or any(c['type'] == 'image' for o in page['outlines'] for e in o['els'] for c in e['content'])


def compress_images(used):
    os.makedirs(os.path.join(SITE, 'images'), exist_ok=True)
    m = {}
    for src in sorted(used):
        path = os.path.join(IMG_DIR, src)
        if not os.path.exists(path):
            continue
        base = os.path.splitext(src)[0].split('-')[-1]
        try:
            im = Image.open(path)
            im.load()
        except Exception:
            dst = src
            shutil.copy(path, os.path.join(SITE, 'images', dst))
            m[src] = dst
            continue
        if im.width > 1600:
            im = im.resize((1600, round(im.height * 1600 / im.width)), Image.LANCZOS)
        has_alpha = im.mode in ('RGBA', 'LA') or (im.mode == 'P' and 'transparency' in im.info)
        dst = base + '.webp'
        im = im.convert('RGBA' if has_alpha else 'RGB')
        im.save(os.path.join(SITE, 'images', dst), 'WEBP', quality=82, method=5)
        m[src] = dst
    return m


def main():
    if os.path.exists(SITE):
        shutil.rmtree(SITE)
    os.makedirs(SITE)
    sections = {}
    for f in glob.glob(os.path.join(JSON_DIR, '*.json')):
        d = json.load(open(f))
        sections[d['section']] = d

    # pick the real section where a "X 1" duplicate exists, merge conflict copies
    plan = []  # (section name, [pages])
    skipped = []
    names = [n for n in SECTION_ORDER if n in sections] + sorted(n for n in sections if n not in SECTION_ORDER)
    for name in names:
        if re.search(r' 1$', name) and name[:-2] in sections:
            if not any(has_body(p) for p in sections[name]['pages']):
                skipped.append(name + ' (empty duplicate)')
                continue
        pages = []
        main_pages = [p for p in sections[name]['pages'] if not p.get('unordered')]
        extra = [p for p in sections[name]['pages'] if p.get('unordered')]
        for p in main_pages:
            p = dict(p)
            p['notes'] = []
            for c in extra:
                if c['title'] != p['title'] or not has_body(c):
                    continue
                if page_text(c) == page_text(p):
                    continue
                if not has_body(p):
                    p['outlines'] = c['outlines']
                    p['notes'].append('Recovered from a OneNote conflict copy of this page (the main copy was empty).')
                else:
                    p.setdefault('conflicts', []).append(c)
            pages.append(p)
        pages = [p for p in pages if p['title'] or has_body(p)]
        if not pages:
            skipped.append(name + ' (no pages)')
            continue
        plan.append((name, pages))

    used = set()
    def collect(els):
        for e in els:
            for c in e['content']:
                if c['type'] == 'image' and c.get('src'):
                    used.add(c['src'])
            collect(e['children'])
    for _, pages in plan:
        for p in pages:
            for o in p['outlines']:
                collect(o['els'])
            for c in p.get('conflicts', []):
                for o in c['outlines']:
                    collect(o['els'])
    img_map = compress_images(used)

    sidebar = []
    home = ['# Vennsa', '', 'Worldbuilding notes, converted from OneNote.', '']
    empties = []
    for name, pages in plan:
        sdir = slug(name)
        os.makedirs(os.path.join(SITE, sdir), exist_ok=True)
        sidebar.append(f'- **{name}**')
        home.append(f'## {name}')
        home.append('')
        seen = set()
        for p in pages:
            fn = slug(p['title'] or 'untitled')
            while fn in seen:
                fn += '-2'
            seen.add(fn)
            ctx = Ctx(img_map, '../images/')
            md = page_md(p, ctx)
            if p.get('notes'):
                lines = md.split('\n', 2)
                md = lines[0] + '\n\n' + '\n'.join(f'> {n}' for n in p['notes']) + '\n\n' + (lines[2] if len(lines) > 2 else '')
            for c in p.get('conflicts', []):
                cm = page_md(c, ctx).split('\n', 1)[1]
                md += '\n---\n\n## Conflict copy\n\n> OneNote kept a second, conflicting version of this page. Its content is below; merge or delete it.\n\n' + cm
            if not has_body(p):
                md += '\n*(empty page)*\n'
                empties.append(f'{name} / {p["title"]}')
            open(os.path.join(SITE, sdir, fn + '.md'), 'w').write(md)
            title = p['title'] or 'Untitled'
            sidebar.append(f'  - [{title}]({sdir}/{fn}.md)')
            home.append(f'- [{title}]({sdir}/{fn}.md)' + ('' if has_body(p) else ' *(empty)*'))
        home.append('')
    open(os.path.join(SITE, 'sidebar.md'), 'w').write('\n'.join(sidebar) + '\n')
    open(os.path.join(SITE, 'README.md'), 'w').write('\n'.join(home))
    open(os.path.join(SITE, '.nojekyll'), 'w').write('')
    shutil.copy(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'viewer.html'), os.path.join(SITE, 'index.html'))
    json.dump({'skipped': skipped, 'empty_pages': empties, 'images': len(img_map)},
              open('build_report.json', 'w'), indent=1)
    print(json.dumps({'skipped': skipped, 'empty_pages': empties, 'images': len(img_map)}, indent=1))


main()
