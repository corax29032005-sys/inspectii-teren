import { DueDate, Photo, StatusTag } from './ui.jsx';
import { formatValue, isNonCompliant, limits } from '../labels.js';

export function InspectionHeader({ inspection, children }) {
  const { site, template, status, dueDate } = inspection;
  return (
    <header className="sheet-head">
      <h1>{site?.name}</h1>
      <p>{site?.address}, {site?.city}</p>
      <dl className="facts">
        <div><dt>Șablon</dt><dd>{template?.name}</dd></div>
        <div><dt>Termen</dt><dd><DueDate day={dueDate} open={!['SUBMITTED', 'APPROVED', 'CANCELLED'].includes(status)} /></dd></div>
        <div><dt>Stare</dt><dd><StatusTag status={status} /></dd></div>
        {children}
      </dl>
    </header>
  );
}

export function InspectionRead({ inspection, loadPhoto }) {
  const { template, answers, photos, notes } = inspection;
  const answerOf = (item) => answers.find((a) => a.itemId === item.id);
  const Photos = ({ itemId, label }) => {
    const list = photos.filter((p) => (p.itemId ?? null) === itemId);
    return list.length > 0 && <div className="photos">{list.map((p, i) => <Photo key={p.id} load={() => loadPhoto(p.id)} pending={p.pending} label={`${label}, fotografia ${i + 1}`} />)}</div>;
  };
  return (
    <div className="sheet">
      <ol className="questions">
        {template.items.map((item) => {
          const answer = answerOf(item);
          const bad = isNonCompliant(item, answer?.value);
          return (
            <li key={item.id} className="question">
              <p className="question-text">{item.text} {item.critical && <span className="critical">Critic</span>}</p>
              <p className={`answer ${bad ? 'answer-bad' : ''}`}>{formatValue(answer?.value)}{bad && <span className="tag tag-rejected">Neconform</span>}
                {bad && limits(item) && <small>Limita: {limits(item)}</small>}</p>
              {answer?.note && <p className="note">{answer.note}</p>}
              <Photos itemId={item.id} label={item.text} />
            </li>
          );
        })}
      </ol>
      <section className="question"><h2>Observații generale</h2><p className="prewrap">{notes || <span className="muted">Fără observații</span>}</p>
        <Photos itemId={null} label="Fotografie generală" /></section>
    </div>
  );
}
