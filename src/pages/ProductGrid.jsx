import ProductCard from '../ProductCard'

export function ProductGrid({ products, wishlist, onWishlist, onAdd, onBuy, onOpen, onShare, wishlistActionLabel }) {
  return <div className="product-grid">{products.map((product) => (
    <ProductCard key={product.id} product={product} wished={wishlist.includes(product.id)} wishlistActionLabel={wishlistActionLabel} onWishlist={onWishlist} onAdd={onAdd} onBuy={onBuy} onOpen={onOpen} onShare={onShare} />
  ))}</div>
}

export function ProductGridSkeleton({ label = 'Loading products', count = 8 }) {
  return <div className="product-grid" role="status" aria-label={label} aria-busy="true">
    {Array.from({ length: count }, (_, index) => <article className="product-skeleton" key={index} aria-hidden="true">
      <span />
      <div><i /><i /><b /><i /></div>
    </article>)}
  </div>
}
