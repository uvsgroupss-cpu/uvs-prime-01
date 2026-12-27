import { PageLink } from './PageLayout'

export default function NotFoundPage({ navigate }) {
  return <main className="page-shell not-found-page"><span className="eyebrow">A LITTLE DETOUR</span><strong className="not-found-code">404</strong><h1>This page wandered off.</h1><p>We couldn’t find what you were looking for, but there are plenty of good things to discover.</p><PageLink className="button button-primary" to="/" navigate={navigate}>Back to the good stuff</PageLink></main>
}
