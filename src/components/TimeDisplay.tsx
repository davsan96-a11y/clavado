import { splitTime, humanTime } from '../lib/time';

/** Tiempo en formato cronómetro MM:SS.mmm, en tipografía monoespaciada */
export function TimeDisplay({
  ms,
  size = 'lg',
  testId,
  caption = true,
}: {
  ms: number;
  size?: 'xl' | 'lg' | 'md' | 'sm';
  testId?: string;
  caption?: boolean;
}) {
  const t = splitTime(ms);
  return (
    <div className={`timedisp timedisp-${size}`}>
      <div className="timedisp-digits" data-testid={testId} aria-label={humanTime(ms)}>
        <span>{t.mm}</span>
        <span className="timedisp-sep">:</span>
        <span>{t.ss}</span>
        <span className="timedisp-dot">.</span>
        <span className="timedisp-ms">{t.ms}</span>
      </div>
      {caption && (size === 'xl' || size === 'lg') && (
        <div className="timedisp-caption" aria-hidden="true">
          <span>min</span>
          <span>seg</span>
          <span>milésimas</span>
        </div>
      )}
    </div>
  );
}
