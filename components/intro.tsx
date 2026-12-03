'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Home,
  Landmark,
  PiggyBank,
  PieChart,
  Plus,
  ReceiptText,
  TrendingUp,
} from 'lucide-react';
import { DateTile } from '@/components/recurring';

// Seen once per device; Settings can show it again.
const STORED_INTRO = 'wealth:intro:v1';
export function introSeen() {
  try {
    return localStorage.getItem(STORED_INTRO) === '1';
  } catch {
    return true;
  }
}
function markSeen() {
  try {
    localStorage.setItem(STORED_INTRO, '1');
  } catch {
    /* Then it may show again; harmless. */
  }
}

type Slide = { title: string; text: string; art: ReactNode };

const SLIDES: Slide[] = [
  {
    title: 'Todo o teu dinheiro, num só sítio',
    text: 'Vê quanto tens, onde está e para que serve. Sem folhas de cálculo.',
    art: (
      <div className="art-hero">
        <small>Património</small>
        <b>
          24 850<span>,00 €</span>
        </b>
        <em>▲ + 1 240 € no mercado</em>
        <div className="art-bar">
          <i style={{ flexGrow: 5, ['--c' as string]: 'var(--purpose-1)' }} />
          <i style={{ flexGrow: 3, ['--c' as string]: 'var(--purpose-2)' }} />
          <i style={{ flexGrow: 2, ['--c' as string]: 'var(--purpose-3)' }} />
          <i className="hatched" style={{ flexGrow: 2 }} />
        </div>
      </div>
    ),
  },
  {
    title: 'Contas: onde está',
    text: 'Um banco, uma corretora, um mealheiro. Cada conta guarda o seu saldo — e, se investires, quanto vale hoje.',
    art: (
      <ul className="art-list">
        <li>
          <span style={{ ['--c' as string]: 'var(--place-1)' }}>
            <Landmark />
          </span>
          Banco<b>8 200 €</b>
        </li>
        <li>
          <span style={{ ['--c' as string]: 'var(--place-2)' }}>
            <TrendingUp />
          </span>
          Corretora<b>16 400 €</b>
        </li>
        <li>
          <span style={{ ['--c' as string]: 'var(--place-3)' }}>
            <PiggyBank />
          </span>
          Mealheiro<b>250 €</b>
        </li>
      </ul>
    ),
  },
  {
    title: 'Finalidades: para que serve',
    text: 'Cada conta divide o seu dinheiro por destinos como Casa ou Emergência, e cada destino pode ter vários objetivos. O total não muda — só fica organizado.',
    art: (
      <div className="art-goals">
        {[
          ['Emergência', 'var(--purpose-1)', 82],
          ['Casa', 'var(--purpose-2)', 45],
          ['Férias', 'var(--purpose-3)', 100],
        ].map(([name, color, done]) => (
          <div key={name as string} style={{ ['--c' as string]: color }}>
            <svg viewBox="0 0 40 40" aria-hidden="true">
              <circle cx="20" cy="20" r="16" className="ring-track" />
              <circle
                cx="20"
                cy="20"
                r="16"
                className="ring-fill"
                style={{
                  stroke: color as string,
                  strokeDasharray: `${((done as number) / 100) * 100.5} 100.5`,
                }}
              />
            </svg>
            <b>{name}</b>
            <small>{done}%</small>
          </div>
        ))}
      </div>
    ),
  },
  {
    title: 'Recorrentes: o que se repete',
    text: 'Renda, salário, subscrições. Regista uma vez e, quando chegar o dia, a app pede-te para confirmar ou saltar.',
    art: (
      <ul className="art-recurring">
        <li>
          <DateTile date="2026-12-01" effect="EXPENSE" />
          <span>
            Renda
            <small>Todos os meses, ao dia 1</small>
          </span>
          <b>−750 €</b>
          <em>Confirmar</em>
        </li>
        <li>
          <DateTile date="2026-12-05" effect="INCOME" />
          <span>
            Salário
            <small>Todos os meses, ao dia 5</small>
          </span>
          <b className="in">+1 800 €</b>
        </li>
        <li>
          <DateTile date="2026-12-18" effect="EXPENSE" />
          <span>
            Netflix
            <small>Todos os meses, ao dia 18</small>
          </span>
          <b>−13,99 €</b>
        </li>
      </ul>
    ),
  },
  {
    title: 'Tudo começa no +',
    text: 'Escreve o montante, escolhe de onde sai e para onde vai, guarda. Se é entrada, saída, transferência ou alocação, a app percebe sozinha.',
    art: (
      <div className="art-plus">
        <div className="art-tiles">
          <span data-kind="income">
            <ArrowDownLeft /> Entrada
          </span>
          <span data-kind="expense">
            <ArrowUpRight /> Saída
          </span>
          <span data-kind="transfer">
            <ArrowLeftRight /> Transferir
          </span>
          <span data-kind="allocate">
            <PieChart /> Alocar
          </span>
        </div>
        <div className="art-dock">
          <Home />
          <Landmark />
          <i>
            <Plus />
          </i>
          <PieChart />
          <ReceiptText />
        </div>
      </div>
    ),
  },
];

export function Intro({ onDone }: { onDone: () => void }) {
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const last = index === SLIDES.length - 1;

  useEffect(() => {
    const node = track.current;
    if (!node) return;
    const onScroll = () =>
      setIndex(Math.round(node.scrollLeft / Math.max(1, node.clientWidth)));
    node.addEventListener('scroll', onScroll, { passive: true });
    return () => node.removeEventListener('scroll', onScroll);
  }, []);

  function goTo(next: number) {
    const node = track.current;
    if (!node) return;
    node.scrollTo({ left: next * node.clientWidth, behavior: 'smooth' });
  }
  function finish() {
    markSeen();
    onDone();
  }

  return (
    <section className="intro" aria-label="Introdução">
      <div className="intro-top">
        <span className="brand">
          <span className="brand-mark" aria-hidden="true" />
          wealth
        </span>
        {!last && (
          <button type="button" className="text-btn" onClick={finish}>
            Saltar
          </button>
        )}
      </div>
      <div className="intro-track" ref={track}>
        {SLIDES.map((slide, at) => (
          <section
            key={slide.title}
            className="intro-slide"
            data-active={at === index ? '' : undefined}
            aria-hidden={at !== index}
          >
            <div className="intro-art">{slide.art}</div>
            <h2>{slide.title}</h2>
            <p>{slide.text}</p>
          </section>
        ))}
      </div>
      <div className="intro-foot">
        <div className="dots" aria-hidden="true">
          {SLIDES.map((slide, at) => (
            <i key={slide.title} data-on={at === index ? '' : undefined} />
          ))}
        </div>
        <button
          type="button"
          className="btn primary wide"
          onClick={() => (last ? finish() : goTo(index + 1))}
        >
          {last ? 'Começar' : 'Seguinte'}
        </button>
      </div>
    </section>
  );
}
