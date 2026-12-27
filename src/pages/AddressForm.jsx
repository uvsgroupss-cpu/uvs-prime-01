

export function AddressForm({ address, busy, onCancel, onSubmit }) {
  return <form className="account-address-form" onSubmit={onSubmit}>
    <label>Full name<input name="fullName" required minLength="2" maxLength="100" autoComplete="name" defaultValue={address?.fullName || ''} /></label>
    <label>Phone number<input name="phone" type="tel" required pattern="\+?[0-9]{10,14}" autoComplete="tel" defaultValue={address?.phone || ''} /></label>
    <label>Address line<input name="line1" required minLength="3" maxLength="180" autoComplete="address-line1" defaultValue={address?.line1 || ''} /></label>
    <label>Locality / area<input name="locality" required minLength="2" maxLength="100" autoComplete="address-line2" defaultValue={address?.locality || ''} /></label>
    <label>City<input name="city" required minLength="2" maxLength="100" autoComplete="address-level2" defaultValue={address?.city || ''} /></label>
    <label>State<input name="state" required minLength="2" maxLength="100" autoComplete="address-level1" defaultValue={address?.state || ''} /></label>
    <label>PIN code<input name="pincode" required inputMode="numeric" pattern="\d{6}" minLength="6" maxLength="6" autoComplete="postal-code" defaultValue={address?.pincode || ''} /></label>
    <label>Landmark <span>(optional)</span><input name="landmark" maxLength="120" defaultValue={address?.landmark || ''} /></label>
    <label className="account-address-default"><input name="isDefault" type="checkbox" defaultChecked={address?.isDefault || false} /> Set as default address</label>
    <div className="account-address-form-actions"><button className="button button-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : address ? 'Save changes' : 'Add address'}</button><button className="button button-outline" type="button" onClick={onCancel} disabled={busy}>Cancel</button></div>
  </form>
}
