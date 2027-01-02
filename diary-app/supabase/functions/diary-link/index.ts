// 비밀 주소 두 개를 받는 서버 함수
//   /diary-link/ics?t=열쇠          캘린더가 읽어 가는 일정(제목과 시간만)
//   /diary-link/sleep?t=열쇠&m=분    아이폰 단축어가 오늘 수면 시간을 저장
import { createClient } from "npm:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const text = (body: string, status = 200, type = "text/plain") =>
  new Response(body, { status, headers: { "Content-Type": type + "; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
const korea = (shift = 0) => new Date(Date.now() + 9 * 36e5 + shift * 864e5).toISOString().slice(0, 10);
const esc = (s: string) => s.replace(/[\\;,]/g, (c) => "\\" + c).replace(/\r?\n/g, "\\n");
// 한 줄은 75바이트까지
const fold = (line: string) => {
  const enc = new TextEncoder(); let out = "", n = 0;
  for (const ch of line) { const b = enc.encode(ch).length; if (n + b > 73) { out += "\r\n "; n = 1; } out += ch; n += b; }
  return out;
};
const stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d+/g, "");

Deno.serve(async (req) => {
  const url = new URL(req.url), token = url.searchParams.get("t") ?? "", path = url.pathname.split("/").pop();
  if (req.method !== "GET" && req.method !== "HEAD") return text("GET만 쓸 수 있습니다.", 405);
  if (!/^[0-9a-f]{48}$/.test(token)) return text("주소가 올바르지 않습니다.", 404);
  try {
    if (path === "sleep") {
      const m = Math.round(Number((url.searchParams.get("m") ?? "").trim().replace(",", ".")));
      if (!Number.isFinite(m) || m < 0 || m > 1440) return text("수면 시간을 읽지 못했습니다. 주소 끝에 분 단위 숫자를 넣어 주세요.", 400);
      const { data, error } = await db.rpc("diary_sleep", { p_token: token, p_day: korea(), p_min: m });
      if (error) throw error;
      if (!data) return text("주소가 올바르지 않습니다.", 404);
      return text(m ? `오늘 수면 시간 ${Math.floor(m / 60)}시간 ${m % 60}분을 기록했습니다.` : "AutoSleep에 오늘 수면 기록이 없습니다.");
    }
    if (path === "ics") {
      const own = await db.from("diary_tokens").select("kind").eq("token", token).eq("kind", "ics").maybeSingle();
      if (own.error) throw own.error;
      if (!own.data) return text("주소가 올바르지 않습니다.", 404);
      const { data, error } = await db.rpc("diary_events", { p_token: token, p_from: korea(-60) });
      if (error) throw error;
      const now = stamp(new Date()), L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//eisenhower-diary//KO", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:다이어리", "X-WR-TIMEZONE:Asia/Seoul", "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H"];
      for (const e of data ?? []) {
        const s = new Date(`${e.date}T00:00:00+09:00`); if (isNaN(+s)) continue;
        s.setTime(+s + e.start * 6e4);
        L.push("BEGIN:VEVENT", `UID:${e.id}@eisenhower-feed`, `DTSTAMP:${now}`, `DTSTART:${stamp(s)}`, `DTEND:${stamp(new Date(+s + Math.max(5, e.dur) * 6e4))}`, `SUMMARY:${esc(e.title ?? "")}`, "END:VEVENT");
      }
      return text([...L, "END:VCALENDAR", ""].map(fold).join("\r\n"), 200, "text/calendar");
    }
    return text("없는 주소입니다.", 404);
  } catch (e) {
    console.error((e as Error)?.message ?? e);
    return text("잠시 뒤 다시 시도해 주세요.", 500);
  }
});
