import { useEffect, useRef, useState } from 'react'
import type { ChecklistItem, Member, Trip } from '../types'
import { uid } from '../utils'

const SHARED = '공용'
const TEMPLATE: [string, string][] = [
  ['여권 / 신분증', '서류'], ['항공권 · 숙소 예약 확인서', '서류'], ['카드 · 현금', '서류'], ['여행자 보험', '서류'],
  ['휴대폰 충전기', '전자기기'], ['보조배터리', '전자기기'], ['멀티 어댑터 (해외)', '전자기기'], ['유심 / eSIM (해외)', '전자기기'],
  ['갈아입을 옷 · 속옷', '의류'], ['잠옷', '의류'], ['편한 신발', '의류'], ['우산 · 우비', '의류'],
  ['세면도구 · 칫솔', '생활·위생'], ['선크림', '생활·위생'], ['물티슈 · 휴지', '생활·위생'],
  ['상비약 (소화제 · 진통제 · 밴드)', '약'],
]

interface Props { trip: Trip; members: Member[]; meId: string; canEdit: boolean; onChange: (t: Trip) => void }

/** 준비물 목록은 기본적으로 참석자별(+공용)로 나눔. 다른 이름도 직접 입력 가능 */
export function Checklist({ trip, members, meId, canEdit, onChange }: Props) {
  const nameOf = (m?: Member) => m?.profile?.display_name || m?.profile?.email?.split('@')[0] || ''
  const memberNames = members.map(nameOf).filter(Boolean)
  const myName = nameOf(members.find((m) => m.user_id === meId)) || SHARED
  const base = [...new Set([...memberNames, SHARED])]
  const [text, setText] = useState('')
  const [cat, setCat] = useState(myName)
  // 멤버 정보가 늦게 오면, 사용자가 아직 고르지 않았을 때만 내 이름으로 맞춤
  const picked = useRef(false)
  useEffect(() => { if (!picked.current) setCat(myName) }, [myName])
  const [customCat, setCustomCat] = useState(false)
  const items = trip.checklist
  const done = items.filter((i) => i.done).length
  const set = (checklist: ChecklistItem[]) => onChange({ ...trip, checklist })
  const nextSort = () => Math.max(0, ...items.map((i) => i.sort)) + 1

  const allCats = [...new Set([...base, ...items.map((i) => i.category)])]

  const add = () => {
    const c = cat.trim() || myName
    if (!text.trim()) return
    set([...items, { id: uid(), text: text.trim(), category: c, done: false, sort: nextSort() }])
    setText('')
    if (customCat) { setCat(c); setCustomCat(false) }
  }
  const renameGroup = (from: string) => {
    const to = prompt(`'${from}' 목록의 새 이름`, from)?.trim()
    if (!to || to === from) return
    set(items.map((i) => (i.category === from ? { ...i, category: to } : i)))
    if (cat === from) setCat(to)
  }
  /** 기본 준비물을 지금 고른 목록(사람)에 추가 */
  const addTemplate = () => {
    const target = (customCat ? cat.trim() : cat) || myName
    const have = new Set(items.filter((i) => i.category === target).map((i) => i.text))
    let s = nextSort()
    set([...items, ...TEMPLATE.filter(([t]) => !have.has(t)).map(([t]) => ({ id: uid(), text: t, category: target, done: false, sort: s++ }))])
  }

  const groups = allCats.filter((c) => items.some((i) => i.category === c))

  return (
    <div className="checklist">
      <div className="stat-row">
        <div className="stat"><span>준비 완료</span><b>{done} / {items.length}</b></div>
      </div>
      {items.length > 0 && (
        <div className="budget-bar"><div style={{ width: `${(done / items.length) * 100}%` }} /><span>{Math.round((done / items.length) * 100)}%</span></div>
      )}
      {canEdit && (
        <div className="card">
          <div className="expense-form checklist-form">
            {customCat ? (
              <input autoFocus placeholder="목록 이름 (예: 아이, 차 안)" value={cat} maxLength={20}
                onChange={(e) => setCat(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && (setCustomCat(false), setCat(myName))} />
            ) : (
              <select value={cat} onChange={(e) => { picked.current = true; if (e.target.value === '__new') { setCustomCat(true); setCat('') } else setCat(e.target.value) }}>
                {allCats.map((c) => <option key={c} value={c}>{c}</option>)}
                <option value="__new">✏️ 직접 입력…</option>
              </select>
            )}
            <input placeholder="준비물 추가 (예: 선글라스)" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
            <button className="btn primary" onClick={add}>추가</button>
          </div>
          <button className="link small" onClick={addTemplate}>+ 기본 준비물을 ‘{cat || myName}’ 목록에 불러오기</button>
        </div>
      )}
      {!items.length && <p className="empty">아직 준비물이 없어요. {canEdit && '목록을 고르고 ‘기본 준비물 불러오기’로 시작해 보세요.'}</p>}
      <div className="cost-grid">
        {groups.map((g) => (
          <section className="card" key={g}>
            <div className="sec-head">
              <h3>{g} <span className="muted small">{items.filter((i) => i.category === g && i.done).length}/{items.filter((i) => i.category === g).length}</span></h3>
              {canEdit && <button className="link small" onClick={() => renameGroup(g)}>이름 변경</button>}
            </div>
            <ul className="check-list">
              {items.filter((i) => i.category === g).map((i) => (
                <li key={i.id} className={i.done ? 'done' : ''}>
                  <label className="check">
                    <input type="checkbox" checked={i.done} disabled={!canEdit} onChange={() => set(items.map((x) => (x.id === i.id ? { ...x, done: !x.done } : x)))} />
                    <span>{i.text}</span>
                  </label>
                  {canEdit && <button className="icon-btn" aria-label="삭제" onClick={() => set(items.filter((x) => x.id !== i.id))}>✕</button>}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  )
}
