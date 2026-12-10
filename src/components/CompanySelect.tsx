import React, { useEffect, useRef } from 'react';
import { companies } from '../lib/companyCatalog.js';

interface CompanySelectProps {
  activeCompany: string;
  onCompanyChange: (company: string) => void;
  /** Until scripts run, each publisher is a link to its own page of updates. */
  ready: boolean;
}

export default function CompanySelect({ activeCompany, onCompanyChange, ready }: CompanySelectProps) {
  const strip = useRef<HTMLDivElement>(null);

  // A publisher chosen from a shared link can sit far off to the right. Bring the pressed chip
  // into the strip by scrolling the strip only, never the page.
  useEffect(() => {
    const container = strip.current;
    const pressed = container?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!container || !pressed) return;
    const left = pressed.offsetLeft;
    const right = left + pressed.offsetWidth;
    if (left < container.scrollLeft || right > container.scrollLeft + container.clientWidth - 40) {
      container.scrollLeft = Math.max(0, left - 16);
    }
  }, [activeCompany, ready]);

  return (
    <div ref={strip} role="group" aria-label="Filter by lab or provider" className="company-strip">
      {companies.map((company, index) => {
        const isAll = company.name === 'All';
        const content = (
          <>
            {!isAll && company.logo && (
              <span className="company-chip-logo">
                {/* The chip text already names the publisher. */}
                <img src={company.logo} alt="" loading={index < 8 ? 'eager' : 'lazy'} width="16" height="16" />
              </span>
            )}
            {isAll ? 'All publishers' : company.name}
          </>
        );
        return ready ? (
          <button
            type="button"
            key={company.name}
            className="company-chip"
            aria-pressed={activeCompany === company.name}
            onClick={() => onCompanyChange(company.name)}
          >
            {content}
          </button>
        ) : (
          <a
            key={company.name}
            className="company-chip"
            href={isAll ? '/' : `/entities/${company.slug}/`}
            aria-current={isAll ? 'true' : undefined}
          >
            {content}
          </a>
        );
      })}
    </div>
  );
}
