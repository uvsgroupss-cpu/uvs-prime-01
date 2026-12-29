export async function buyWishlistItem(item, addToCart, navigate) {
  if (await addToCart(item)) navigate('/checkout')
}
