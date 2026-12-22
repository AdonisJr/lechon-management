/**
 * Pickup time window for a filter form that submits by address (GET): "From" alone is that time onwards,
 * "To" alone is until then, both is between. Both are optional.
 */
export default function TimeRangeFields({ after = '', before = '', idPrefix = 't' }) {
  return (
    <>
      <label htmlFor={`${idPrefix}after`}>Pickup from<input id={`${idPrefix}after`} type="time" name="after" defaultValue={after} step={900} /></label>
      <label htmlFor={`${idPrefix}before`}>Pickup to<input id={`${idPrefix}before`} type="time" name="before" defaultValue={before} step={900} /></label>
    </>
  );
}
