type Props = {
  items: { id: string; text: string }[];
  connected: boolean;
  onAsk: (item: { id: string; text: string }) => void;
  onRemove: (id: string) => void;
};

/** Questions asked with no signal, waiting on this phone until the person asks or drops them. */
export function SavedQuestions({ items, connected, onAsk, onRemove }: Props) {
  if (items.length === 0) return null;
  return (
    <section className="panel section saved-questions" aria-label="Questions saved while offline">
      <h2>Saved while offline</h2>
      <ul className="plain-list">
        {items.map((item) => (
          <li key={item.id}>
            <span>{item.text}</span>
            <span className="saved-actions">
              <button type="button" className="button secondary small" disabled={!connected} onClick={() => onAsk(item)}>
                Ask now
              </button>
              <button type="button" className="button secondary small" onClick={() => onRemove(item.id)}>
                Remove
              </button>
            </span>
          </li>
        ))}
      </ul>
      {!connected && <p className="note">They stay on this phone until you ask them with a connection.</p>}
    </section>
  );
}
