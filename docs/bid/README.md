# 입찰관리 bid-ai 시험

`supabase/functions/bid-ai/` (공고문 AI 판독) 시험 코드와 사람이 읽은 정답표입니다.

- `truth_20.json`: 2026-12-11 「면허 공고문 확인」 공고 20건을 사람이 공고문에서 직접 읽은 판정. AI 결과와 대조할 때 기준으로 씁니다.
- `ai_test.mjs`: 가짜 Claude API 서버로 `ai.ts` 를 시험합니다(진짜 키·호출 없음). `npm install` 뒤 `npm test`.
- `extract_test.mjs`: 나라장터 첨부 공고문을 내려받아 `extract.ts` 로 글자를 꺼냅니다. 대상 목록 `targets.json` 이 필요하며, 내려받은 공고문·결과는 저장소에 넣지 않습니다(`.gitignore`).

이 폴더는 공개 사이트에서 제외됩니다(`_config.yml` exclude).
