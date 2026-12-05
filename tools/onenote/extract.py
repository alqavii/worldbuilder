"""Extract a OneNote .one section into a JSON tree of pages.
usage: python3 -I extract.py <file.one> <out.json> <imgdir> <img_prefix>"""
import sys, os, json, struct, hashlib
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'vendor'))
from pyOneNote.OneDocument import OneDocment
from pyOneNote.FileNode import PropertyID, PrtFourBytesOfLengthFollowedByData

NAMES = {k & 0x7fffffff: v for k, v in PropertyID._property_id_name_mapping.items()}
# a few ids pyOneNote collapses / lacks
NAMES[0x24001C1F] = 'ContentChildNodes'
NAMES[0x24001C20] = 'ElementChildNodes'
NAMES[0x24001D5F] = 'StructureElementChildNodes'
NAMES[0x1C001C22] = 'RichEditTextUnicode'
NAMES[0x1C003498] = 'TextExtendedAscii'
NAMES[0x1C001E12] = 'TextRunIndex'
NAMES[0x24001E13] = 'TextRunFormatting'
NAMES[0x2000342C] = 'ParagraphStyle'
NAMES[0x1C00345A] = 'ParagraphStyleId'
NAMES[0x24001C26] = 'ListNodes'
NAMES[0x20001C3F] = 'PictureContainer'
NAMES[0x1C001E20] = 'WzHyperlinkUrl'


def pname(prid):
    v = prid.value & 0x7fffffff
    return NAMES.get(v) or NAMES.get(prid.value) or hex(v)


def raw(d):
    if isinstance(d, PrtFourBytesOfLengthFollowedByData):
        return d.Data
    if isinstance(d, list):
        return [str(x) for x in d]
    return d


def walk(fnl, out):
    for frag in fnl.fragments:
        for n in frag.fileNodes:
            out.append(n)
            for c in n.children:
                walk(c, out)


def main(path, outp, imgdir, prefix):
    with open(path, 'rb') as f:
        doc = OneDocment(f)
        nodes = []
        walk(doc.root_file_node_list, nodes)
        files = doc.get_files()

    # current revision per object space = last role-1 declaration (default context), else last revision
    deps, last = {}, {}
    for space, rid, dep, ctx in doc.revs:
        deps[(space, rid)] = dep
        if ctx is None:
            last[space] = rid
    current = dict(last)
    for space, rid, role in doc.roledecls:
        if role == 1:
            current[space] = rid
    rank = {}
    for space, rid in current.items():
        chain = []
        r = rid
        while r and (space, r) in deps and r not in chain:
            chain.append(r)
            r = deps[(space, r)]
        for i, r_ in enumerate(reversed(chain)):
            rank[(space, r_)] = i
    all_nodes = nodes
    nodes = sorted([n for n in nodes if (n.space, getattr(n, 'rev', None)) in rank],
                   key=lambda n: rank[(n.space, n.rev)])  # stable: file order within a revision
    by_space = {}
    for n in nodes:
        ps = getattr(n, 'propertySet', None)
        if ps is None:
            continue
        objs = by_space.setdefault(n.space, {})
        if hasattr(n, 'decl'):
            oid = str(n.decl.body.oid)
            jcid = str(n.decl.body.jcid)
        elif hasattr(n, 'revision_oid'):
            oid = n.revision_oid
            jcid = objs.get(oid, {}).get('jcid', '?')
        else:
            continue
        b = ps.body
        props = {}
        for i in range(b.cProperties):
            try:
                props[pname(b.rgPrids[i])] = raw(b.rgData[i])
            except Exception:
                pass
            if b.rgPrids[i].type == 2:  # bool true/false stored in id
                props[pname(b.rgPrids[i])] = b.rgPrids[i].boolValue
        objs[oid] = {'jcid': jcid, 'props': props, 'space': n.space}  # later revisions win

    # file data (images) keyed by object id
    store = {}
    for n in all_nodes:
        if type(getattr(n, 'data', None)).__name__ == 'FileDataStoreObjectReferenceFND':
            store[str(n.data.guidReference).lower()] = n.data.fileDataStoreObject.FileData
    filedata_by_space = {}
    for n in nodes:
        if type(getattr(n, 'data', None)).__name__ == 'ObjectDeclarationFileData3RefCountFND':
            g = n.data.FileDataReference.StringData.replace('<ifndf>{', '').replace('}', '').lower()
            if g in store:
                filedata_by_space.setdefault(n.space, {})[str(n.data.oid)] = (store[g], n.data.Extension.StringData)
    objs = {}
    filedata = {}

    def text_of(p):
        if 'RichEditTextUnicode' in p and isinstance(p['RichEditTextUnicode'], bytes):
            t = p['RichEditTextUnicode'].decode('utf-16-le', 'replace')
        elif 'TextExtendedAscii' in p and isinstance(p['TextExtendedAscii'], bytes):
            t = p['TextExtendedAscii'].decode('cp1252', 'replace')
        else:
            return None
        return t.replace('\x00', '')

    def children(o, key):
        v = o['props'].get(key)
        if not isinstance(v, list):
            return []
        out = []
        for c in v:
            if c not in objs:
                continue
            if 'OutlineGroup' in objs[c]['jcid']:
                out.extend(children(objs[c], 'ElementChildNodes'))
            else:
                out.append(c)
        return out

    imgcount = [0]

    def fmt_runs(o):
        p = o['props']
        t = text_of(p)
        if t is None:
            return None
        runs = []
        idx = p.get('TextRunIndex')
        fmts = p.get('TextRunFormatting')
        bounds = []
        if isinstance(idx, bytes) and isinstance(fmts, list):
            bounds = list(struct.unpack('<%dI' % (len(idx) // 4), idx))
        starts = [0] + bounds
        ends = bounds + [len(t)]
        for k, (s, e) in enumerate(zip(starts, ends)):
            seg = t[s:e]
            if not seg:
                continue
            fp = {}
            if isinstance(fmts, list) and k < len(fmts) and fmts[k] in objs:
                fp = objs[fmts[k]]['props']
            link = None
            for kk, vv in fp.items():
                if isinstance(vv, bytes) and kk in ('WzHyperlinkUrl',):
                    link = vv.decode('utf-16-le', 'replace').rstrip('\x00')
            runs.append({'t': seg, 'b': fp.get('Bold') is True, 'i': fp.get('Italic') is True,
                         'u': fp.get('Underline') is True, 's': fp.get('Strikethrough') is True,
                         'link': link})
        style = None
        sref = p.get('ParagraphStyle')
        if isinstance(sref, list) and sref and sref[0] in objs:
            sp = objs[sref[0]]['props']
            sid = sp.get('ParagraphStyleId')
            if isinstance(sid, bytes):
                style = sid.decode('utf-16-le', 'replace').rstrip('\x00')
            if style is None:
                sp_bold = sp.get('Bold')
            for r in runs:  # style-level bold/italic
                if sp.get('Bold') is True: r['b'] = True
                if sp.get('Italic') is True: r['i'] = True
        return {'type': 'text', 'style': style, 'runs': runs}

    def image(o):
        p = o['props']
        pc = p.get('PictureContainer')
        data = None
        if isinstance(pc, list) and pc:
            data = filedata.get(pc[0])
        if not data:
            return {'type': 'image', 'src': None, 'alt': ''}
        content, ext = data
        ext = (ext or '.png').lower()
        if not ext.startswith('.'):
            ext = '.' + ext
        h = hashlib.sha1(content).hexdigest()[:12]
        fn = f'{prefix}-{h}{ext}'
        os.makedirs(imgdir, exist_ok=True)
        fp = os.path.join(imgdir, fn)
        if not os.path.exists(fp):
            with open(fp, 'wb') as fo:
                fo.write(content)
        alt = p.get('ImageAltText')
        alt = alt.decode('utf-16-le', 'replace').rstrip('\x00') if isinstance(alt, bytes) else ''
        return {'type': 'image', 'src': fn, 'alt': alt}

    def content(oid):
        o = objs[oid]
        j = o['jcid']
        if 'RichText' in j:
            return fmt_runs(o)
        if 'Image' in j:
            return image(o)
        if 'TableNode' in j:
            rows = []
            for r in children(o, 'ElementChildNodes'):
                cells = []
                for c in children(objs[r], 'ElementChildNodes'):
                    cells.append([e for e in (element(x) for x in children(objs[c], 'ElementChildNodes')) if e])
                rows.append(cells)
            return {'type': 'table', 'rows': rows}
        if 'EmbeddedFile' in j:
            return {'type': 'text', 'style': None, 'runs': [{'t': '[embedded file]', 'b': False, 'i': True, 'u': False, 's': False, 'link': None}]}
        return None

    def element(oid):
        o = objs[oid]
        if 'OutlineElement' not in o['jcid']:
            return None
        p = o['props']
        lst = None
        ln = p.get('ListNodes')
        if isinstance(ln, list) and ln and ln[0] in objs:
            f = objs[ln[0]]['props'].get('NumberListFormat')
            fs = f.decode('utf-16-le', 'replace') if isinstance(f, bytes) else ''
            lst = 'ol' if any(ch in fs for ch in '�') or (len(fs) > 0 and '\x03' in fs) else 'ul'
            lst = {'kind': lst, 'fmt': fs.encode('unicode_escape').decode()}
        return {'list': lst,
                'content': [c for c in (content(x) for x in children(o, 'ContentChildNodes')) if c],
                'children': [e for e in (element(x) for x in children(o, 'ElementChildNodes')) if e]}

    # pages: one object space per page; root role 1 = page manifest
    roots = {}
    metaroot = {}
    for ctx, space, oid, role, rid in sorted([r for r in doc.roots if (r[1], r[4]) in rank], key=lambda r: rank[(r[1], r[4])]):
        if role == 1:
            roots[space] = oid
        if role == 2:
            metaroot[space] = oid
    # page metadata objects in section space carry title + level, find via jcidPageMetaData per space
    pages = {}
    for space, root in roots.items():
        objs = by_space.get(space, {})
        filedata = filedata_by_space.get(space, {})
        meta = {space: objs[metaroot[space]]['props']} if metaroot.get(space) in objs else {}
        if root not in objs:
            continue
        r = objs[root]
        if 'PageManifest' not in r['jcid']:
            continue
        pagenode = None
        for c in children(r, 'ContentChildNodes'):
            if 'PageNode' in objs[c]['jcid']:
                pagenode = objs[c]
        if pagenode is None:
            continue
        title = ''
        level = 1
        outlines = []
        for c in children(pagenode, 'ElementChildNodes') + children(pagenode, 'StructureElementChildNodes'):
            co = objs[c]
            if 'TitleNode' in co['jcid']:
                for oc in children(co, 'ElementChildNodes')[:1]:
                    for el in children(objs[oc], 'ElementChildNodes')[:1]:
                        e = element(el)
                        if e:
                            title += ''.join(r_['t'] for x in e['content'] if x['type'] == 'text' for r_ in x['runs'])
            elif 'OutlineNode' in co['jcid']:
                op = co['props']
                y = op.get('OffsetFromParentVert')
                x = op.get('OffsetFromParentHoriz')
                y = struct.unpack('<f', y)[0] if isinstance(y, bytes) and len(y) == 4 else 0
                x = struct.unpack('<f', x)[0] if isinstance(x, bytes) and len(x) == 4 else 0
                els = [e for e in (element(el) for el in children(co, 'ElementChildNodes')) if e]
                outlines.append({'y': y, 'x': x, 'els': els})
            elif 'Image' in co['jcid']:
                outlines.append({'y': 0, 'x': 0, 'els': [{'list': None, 'content': [image(co)], 'children': []}]})
        outlines.sort(key=lambda o_: (round(o_['y'], 1), o_['x']))
        md = meta.get(space, {})
        lv = md.get('PageLevel')
        if isinstance(lv, bytes) and len(lv) == 4:
            level = struct.unpack('<I', lv)[0]
        ct = md.get('CachedTitleString')
        if not title.strip() and isinstance(ct, bytes):
            title = ct.decode('utf-16-le', 'replace').rstrip('\x00')
        conflict = metaroot.get(space) in objs and 'Conflict' in objs[metaroot[space]]['jcid']
        pages[space] = {'title': title.strip(), 'level': level, 'outlines': outlines, 'conflict': conflict}

    # page order from section node -> page series -> ChildGraphSpaceElementNodes
    order = []
    for o in [o for d in by_space.values() for o in d.values()]:
        if 'PageSeriesNode' in o['jcid']:
            for g in o['props'].get('ChildGraphSpaceElementNodes', []) or []:
                if g not in order:
                    order.append(g)
    ordered = [pages[s] for s in order if s in pages]
    for s_ in pages:
        if s_ not in order:
            pages[s_]['unordered'] = True
            ordered.append(pages[s_])
    json.dump({'section': os.path.splitext(os.path.basename(path))[0], 'pages': ordered,
               'page_order_found': len([s for s in order if s in pages])}, open(outp, 'w'), indent=1)
    print(os.path.basename(path), 'pages', len(ordered), 'ordered', len([s for s in order if s in pages]),
          'objs', sum(len(d) for d in by_space.values()), 'images', len(os.listdir(imgdir)) if os.path.isdir(imgdir) else 0)


if __name__ == '__main__':
    main(*sys.argv[1:5])
