export default function ProductFields({ product = {} }) {
  return (
    <>
      {product.id && <input type="hidden" name="id" value={product.id} />}
      <label htmlFor="name">Name</label>
      <input id="name" name="name" defaultValue={product.name ?? ''} required maxLength={60} />
      <label htmlFor="description">Description</label>
      <textarea id="description" name="description" defaultValue={product.description ?? ''} maxLength={500} />
      <label htmlFor="cookingMinutes">Usual cooking time, in minutes</label>
      <input id="cookingMinutes" name="cookingMinutes" type="number" min="1" max="1440" step="1" defaultValue={product.cookingMinutes ?? ''} required />
      <label className="check">
        <input type="checkbox" name="needsSlaughterhouse" defaultChecked={product.needsSlaughterhouse ?? true} />
        Goes through the slaughterhouse
      </label>
      <label className="check">
        <input type="checkbox" name="laborByWeight" defaultChecked={product.laborByWeight ?? false} />
        LABOR priced by weight
      </label>
      <p className="muted" style={{ marginTop: 0 }}>When on, typing the kilos for LABOR fills in the price from the rates in Settings, such as for a whole pig. Staff can still change it.</p>
    </>
  );
}
