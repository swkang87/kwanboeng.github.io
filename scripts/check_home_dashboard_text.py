# -*- coding: utf-8 -*-
"""home-dashboard 납품 파일 문자 단위 검사 (개발용 도구 - 운영 화면과 무관).

check-home-dashboard.mjs 가 부른다: python -I check_home_dashboard_text.py <납품 폴더> <long_line_fail 0|1>
결과는 JSON 한 덩어리로 표준 출력에 쓴다.
  - UTF-8 로 읽히는지, BOM 없음, 줄바꿈 CRLF 만, 줄 가운데 제어 문자(CR, 탭 포함) 없음
  - 코드 파일(dashboard.jsx, dashboard.css)의 120자 넘는 줄 수 (long_line_fail=1 이면 실패, 0 이면 경고)
"""
import json
import os
import sys

TEXT_FILES = ['dashboard.jsx', 'dashboard.css', 'README.md', 'CHANGELOG.md']
CODE_FILES = ['dashboard.jsx', 'dashboard.css']
MAX_LINE = 120


def check(path, name, long_fail):
    out = {'file': name, 'fail': [], 'warn': []}
    b = open(path, 'rb').read()
    if b.startswith(b'\xef\xbb\xbf'):
        out['fail'].append('BOM 있음 (BOM 없는 UTF-8 이어야 함)')
        b = b[3:]
    try:
        t = b.decode('utf-8')
    except UnicodeDecodeError as e:
        out['fail'].append('UTF-8 아님: %s' % e)
        return out
    crlf = b.count(b'\r\n')
    lf_only = b.count(b'\n') - crlf
    cr_only = b.count(b'\r') - crlf
    if lf_only:
        out['fail'].append('CRLF 가 아닌 줄바꿈 %d곳 (LF)' % lf_only)
    if cr_only:
        out['fail'].append('줄 가운데 CR %d곳' % cr_only)
    ctrl = 0
    tabs = 0
    for ch in t:
        o = ord(ch)
        if o in (10, 13):
            continue
        if o == 9:
            tabs += 1
        elif o < 32 or o == 127:
            ctrl += 1
    if ctrl:
        out['fail'].append('제어 문자 %d개' % ctrl)
    if tabs:
        out['warn'].append('탭 문자 %d개' % tabs)
    if name in CODE_FILES:
        lines = t.replace('\r\n', '\n').split('\n')
        longs = [i + 1 for i, ln in enumerate(lines) if len(ln) > MAX_LINE]
        out['long_lines'] = len(longs)
        out['longest'] = max([len(ln) for ln in lines] or [0])
        if longs:
            msg = '%d자 넘는 줄 %d개 (가장 긴 줄 %d자, 처음 줄 번호 %s)' % (
                MAX_LINE, len(longs), out['longest'], ','.join(str(x) for x in longs[:8]))
            (out['fail'] if long_fail else out['warn']).append(msg)
    return out


def main():
    root = sys.argv[1]
    long_fail = len(sys.argv) > 2 and sys.argv[2] == '1'
    res = []
    for name in TEXT_FILES:
        p = os.path.join(root, name)
        if os.path.isfile(p):
            res.append(check(p, name, long_fail))
    sys.stdout.write(json.dumps(res, ensure_ascii=True))


if __name__ == '__main__':
    main()
