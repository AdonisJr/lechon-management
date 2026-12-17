export default function CustomerFields({ customer = {} }) {
  return (
    <>
      {customer.id && <input type="hidden" name="id" value={customer.id} />}
      <label htmlFor="name">Name</label>
      <input id="name" name="name" defaultValue={customer.name ?? ''} required maxLength={100} autoComplete="off" />
      <label htmlFor="phone">Phone</label>
      <input id="phone" name="phone" type="tel" defaultValue={customer.phone ?? ''} maxLength={40} placeholder="0917 123 4567" />
      <label htmlFor="address">Address</label>
      <input id="address" name="address" defaultValue={customer.address ?? ''} maxLength={300} />
      <label htmlFor="notes">Notes</label>
      <textarea id="notes" name="notes" defaultValue={customer.notes ?? ''} maxLength={1000} />
    </>
  );
}
