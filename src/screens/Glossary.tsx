// HM26 — Sözlük ekranı: maç ekranındaki kısaltmalar ve teknik terimler. Daha menüsünden açılır.
import React from 'react';
import { GLOSSARY } from '../data/glossary';

export const GlossaryScreen: React.FC = () => (
  <div className="p-4 space-y-4 max-w-2xl mx-auto" data-testid="glossary-screen">
    <header>
      <h1 className="text-primary text-lg font-bold">Sözlük</h1>
      <p className="text-secondary text-[12px] mt-1">Oyunda geçen kısaltmalar ve teknik terimlerin kısa açıklamaları.</p>
    </header>
    {GLOSSARY.map((section) => (
      <section key={section.id} aria-labelledby={`glossary-${section.id}`} className="rounded-xl border border-line bg-surface p-4">
        <h2 id={`glossary-${section.id}`} className="text-accent text-[11px] font-black tracking-wide uppercase mb-2">{section.title}</h2>
        <dl className="divide-y divide-line">
          {section.terms.map((item) => (
            <div key={item.term} className="py-2">
              <dt className="text-primary text-[13px] font-bold">
                {item.term}{item.short && <abbr title={item.term} className="ml-2 text-accent no-underline font-black">{item.short}</abbr>}
              </dt>
              <dd className="text-secondary text-[12px] leading-snug mt-0.5">{item.meaning}</dd>
            </div>
          ))}
        </dl>
      </section>
    ))}
  </div>
);
