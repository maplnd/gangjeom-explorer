// 다이어리 화면의 부탁(코칭 질문, 할 일 분류)을 Claude에게 전한다.
// API 키는 Supabase 비밀값 ANTHROPIC_API_KEY에만 있다. 관리자 본인만 쓸 수 있고 하루 횟수를 제한한다.
import Anthropic from "npm:@anthropic-ai/sdk@1.25.0";
import { createClient } from "npm:@supabase/supabase-js@2";

const URL_ = Deno.env.get("SUPABASE_URL")!, SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, DAILY = 40;
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST" };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
const no = (code: string, status: number) => reply({ code }, status);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return no("bad_request", 405);
  try {
    const auth = req.headers.get("Authorization") ?? "", opt = { auth: { persistSession: false } };
    const mine = createClient(URL_, SERVICE, opt), who = await mine.auth.getUser(auth.replace(/^Bearer /i, ""));
    if (who.error || !who.data.user) return no("not_signed_in", 401);
    // 본인 로그인으로 물어봐야 관리자인지 정확히 알 수 있다
    const asUser = createClient(URL_, req.headers.get("apikey") ?? "", { ...opt, global: { headers: { Authorization: auth } } });
    const admin = await asUser.rpc("is_admin");
    if (admin.error) throw admin.error;
    if (admin.data !== true) return no("not_granted", 403);

    const prompt = (await req.json().catch(() => null))?.prompt;
    if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 200000) return no("bad_request", 400);
    const apiKey = Deno.env.get("ANTHROPIC_API_KEY")?.trim();
    if (!apiKey) return no("no_key", 503);
    const use = await mine.rpc("diary_use", { p_user: who.data.user.id, p_max: DAILY });
    if (use.error) throw use.error;
    if (use.data !== true) return no("daily_limit", 429);

    const claude = new Anthropic({ apiKey, timeout: 65000, maxRetries: 1 });
    const res = await claude.beta.messages.create({
      model: "claude-opus-5-6",
      max_tokens: 16000,
      output_config: { effort: "medium" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      messages: [{ role: "user", content: prompt }],
    });
    if (res.stop_reason !== "end_turn") { console.error("stop", res.stop_reason); return no("failed", 502); }
    return reply({ text: res.content.map((b) => (b.type === "text" ? b.text : "")).join("") });
  } catch (e) {
    // 일기 내용이 기록에 남지 않도록 종류만 적는다
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) { console.error("claude key", e.status); return no("bad_key", 502); }
    if (e instanceof Anthropic.RateLimitError) { console.error("claude rate"); return no("rate_limited", 429); }
    if (e instanceof Anthropic.APIError) {
      const t = (e.error as { error?: { type?: string; message?: string } } | undefined)?.error;
      console.error("claude", e.status, t?.type, t?.message?.slice(0, 200));
      return no(t?.type === "billing_error" || /credit balance/i.test(t?.message ?? "") ? "no_credit" : "failed", 502);
    }
    console.error((e as Error)?.message ?? e);
    return no("failed", 500);
  }
});
