// Supabase Edge Function: site-visits (2026-12-22, 관리포털 「시스템」 → 「홈페이지 방문자」)
// GA4 Data API(v1beta)를 서버에서 불러 홈페이지 방문 숫자를 돌려준다. verify_jwt = true.
//   요청 {force?: true} — 「새로 보기」(10분 지난 캐시만 새로 받음)
//   응답 200 { configured, fetchedAt, stale, error, data } — 비밀값이 없으면 configured:false.
//     data = { today, yesterday, users{today,yesterday,last7,month}, games{같은 칸}, prevMonth{users,startDate,endDate},
//              daily[{date,users}]×30, sources[{key,sessions}], pages[{path,views}]≤5, note } — 받지 못한 값은 null
// 캐시: 표 site_visits_cache(1시간, 실패 뒤 5분은 다시 부르지 않음). 권한: 로그인 + has_perm('system').
// 비밀값: GA4_PROPERTY_ID(숫자 속성 ID) · GA4_SA_JSON(서비스 계정 JSON 전체). 응답·오류·로그에 넣지 않는다.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { handle, type Row } from './handler.ts'

const url = Deno.env.get('SUPABASE_URL') ?? ''
const opts = { auth: { autoRefreshToken: false, persistSession: false } }

Deno.serve((req) => {
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', opts)
  return handle(req, {
    propertyId: Deno.env.get('GA4_PROPERTY_ID') ?? '',
    saJson: Deno.env.get('GA4_SA_JSON') ?? '',
    now: () => Date.now(),
    fetch,
    access: async (auth) => {
      const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY') ?? '', { ...opts, global: { headers: { Authorization: auth } } })
      const { data: who, error } = await caller.auth.getUser(auth.slice(7))
      if (error || !who?.user) return 'login'
      const { data: ok, error: e2 } = await caller.rpc('has_perm', { p_key: 'system' })
      return e2 ? 'error' : ok === true ? 'ok' : 'denied'
    },
    read: async (id) => {
      const { data, error } = await admin.from('site_visits_cache').select('*').eq('property_id', id).maybeSingle()
      if (error) throw new Error('cache read')
      return data as Row | null
    },
    write: async (row) => {
      const { error } = await admin.from('site_visits_cache').upsert(row)
      if (error) console.error('site-visits cache write failed:', error.code)
    },
  })
})
