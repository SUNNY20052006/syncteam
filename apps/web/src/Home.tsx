import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Cloud,
  FileImage,
  History,
  Image,
  LockKeyhole,
  MessageSquare,
  Pencil,
  Shapes,
  Users,
  WifiOff,
} from 'lucide-react';
import { Logo } from './Logo';
import { HomePreview } from './HomePreview';
import { InvitationsButton } from './Invitations';
import type { User } from './api';

const ribbonFeatures = [
  {
    id: 'ink',
    items: ['Live collaboration', 'Connected flowcharts', 'Shared cursors', 'Offline editing'],
  },
  {
    id: 'yellow',
    items: ['Sticky notes', 'Image uploads', 'Private canvases', 'Comments in sync'],
  },
];

function FeatureRibbons() {
  return (
    <section className="home-ribbons" aria-label="SyncTeam capabilities">
      {ribbonFeatures.map(({ id, items }) => (
        <div className={`home-ribbon home-ribbon-${id}`} key={id}>
          <div className="home-ribbon-track">
            {[0, 1].map((copy) => (
              <ul className="home-ribbon-group" key={copy} aria-hidden={copy === 1 || undefined}>
                {items.map((label) => (
                  <li key={label}>{label}</li>
                ))}
              </ul>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}

export function Home({ user, navigate }: { user: User | null; navigate: (path: string) => void }) {
  return (
    <div className="home-page">
      <header className="home-header">
        <div className="home-header-inner">
          <div className="home-logo">
            <Logo />
          </div>
          <span className="home-tagline">Think together</span>
          <nav className="home-account-actions" aria-label="Account navigation">
            {user ? (
              <>
                <InvitationsButton />
                <button className="button primary" onClick={() => navigate('/dashboard')}>
                  My workspace <ArrowRight size={18} aria-hidden="true" />
                </button>
              </>
            ) : (
              <>
                <button className="home-signin" onClick={() => navigate('/signin')}>
                  Sign in
                </button>
                <button className="button primary" onClick={() => navigate('/signup')}>
                  Sign up <ArrowRight size={18} aria-hidden="true" />
                </button>
              </>
            )}
          </nav>
        </div>
      </header>
      <main>
        <section className="home-hero">
          <div className="home-copy">
            <h1>
              Think out loud.
              <br />
              Make it
              <br />
              together.
            </h1>
            <p>
              One infinite canvas for all your “what ifs.” Sketch a thought, map a plan, or leave a
              sticky note. Bring your people and make something of it — together.
            </p>
            <div className="home-reassurance">
              <span>
                <Check size={14} aria-hidden="true" /> See each other’s edits
              </span>
              <span>
                <Check size={14} aria-hidden="true" /> Keep creating offline
              </span>
            </div>
          </div>
          <div className="home-visual">
            <div className="home-preview-caption">
              <Users size={18} aria-hidden="true" /> Better with your people
            </div>
            <HomePreview />
          </div>
        </section>
        <FeatureRibbons />
        <section
          className="home-product home-section"
          id="canvas-features"
          aria-labelledby="home-product-title"
        >
          <div className="home-section-heading">
            <h2 id="home-product-title">Give every idea a place to grow.</h2>
            <p>
              A sketch, a flowchart, a half-formed thought. Get it onto a shared canvas and give
              your team something to build on.
            </p>
          </div>
          <div className="home-product-grid">
            <article className="home-product-card product-drawing">
              <Shapes size={26} aria-hidden="true" />
              <h3>Sketch the idea. Connect the plan.</h3>
              <p>
                Draw freehand, add shapes and sticky notes, and connect them with arrows that follow
                as your plan moves. Put words wherever you need them.
              </p>
              <div
                className="product-flow"
                role="img"
                aria-label="A thought connected to a plan and a shared next step"
              >
                <span className="product-flow-node">A thought</span>
                <span className="product-flow-link" aria-hidden="true" />
                <span className="product-flow-node">A plan</span>
                <span className="product-flow-link" aria-hidden="true" />
                <span className="product-flow-node">A next step</span>
              </div>
            </article>
            <article className="home-product-card product-together" id="collaboration">
              <Users size={26} aria-hidden="true" />
              <h3>Your people, on the same canvas.</h3>
              <p>
                Invite up to three teammates to edit alongside you. See their cursors, follow their
                thinking, and watch the diagram take shape together.
              </p>
              <div className="product-presence" aria-hidden="true">
                <span>A</span>
                <span>J</span>
                <span>M</span>
                <span>You</span>
              </div>
            </article>
            <article className="home-product-card product-comments">
              <MessageSquare size={26} aria-hidden="true" />
              <h3>Keep the conversation with the idea.</h3>
              <p>
                Pin a comment to the canvas, reply in context, and see new feedback arrive while you
                work. The discussion stays with the work it belongs to.
              </p>
              <div
                className="product-comment-example"
                role="img"
                aria-label="Example of teammates discussing an idea in a canvas comment"
              >
                <div className="product-comment-message">
                  <span className="product-comment-avatar" aria-hidden="true">
                    A
                  </span>
                  <div>
                    <strong>Alex</strong>
                    <p>Could we connect these two?</p>
                  </div>
                </div>
                <div className="product-comment-message product-comment-reply">
                  <span className="product-comment-avatar" aria-hidden="true">
                    J
                  </span>
                  <div>
                    <strong>Jamie</strong>
                    <p>That’s the next step.</p>
                  </div>
                </div>
              </div>
            </article>
            <article className="home-product-card product-recovery" id="work-recovery">
              <History size={26} aria-hidden="true" />
              <h3>Pick up where you left off.</h3>
              <p>
                Your work saves automatically. Keep editing if your connection drops, sync when
                you’re back, and use saved history when you need to step back.
              </p>
              <div className="product-recovery-note">
                <WifiOff size={22} aria-hidden="true" />
                <span>
                  A connection can wait.
                  <br />
                  <strong>Your ideas don’t have to.</strong>
                </span>
              </div>
            </article>
          </div>
        </section>
        <section
          className="home-capabilities home-section"
          aria-label="More ways to make the canvas yours"
        >
          <article>
            <LockKeyhole aria-hidden="true" />
            <h3>Share on your terms.</h3>
            <p>
              Keep a canvas private, invite an editor, or give someone a view of the work without
              editing access.
            </p>
          </article>
          <article>
            <FileImage aria-hidden="true" />
            <h3>Take the work with you.</h3>
            <p>
              Export your canvas as PNG, SVG, PDF or JSON when it’s time to present, share or keep a
              copy.
            </p>
          </article>
          <article>
            <Image aria-hidden="true" />
            <h3>Bring the picture in.</h3>
            <p>
              Upload images or paste them onto your canvas. Give a sketch the reference, context or
              inspiration it needs.
            </p>
          </article>
          <article>
            <Shapes aria-hidden="true" />
            <h3>Room for every project.</h3>
            <p>
              Keep different projects on separate canvases, and find the one you need from your
              workspace.
            </p>
          </article>
        </section>
        <section
          className="home-workflow home-section"
          id="getting-started"
          aria-labelledby="home-workflow-title"
        >
          <div className="home-section-heading">
            <h2 id="home-workflow-title">From the first thought to the shared plan.</h2>
            <p>Make a little space, bring your people, and start with what you know.</p>
          </div>
          <div className="home-workflow-grid">
            <article>
              <Pencil aria-hidden="true" />
              <h3>Open a canvas.</h3>
              <p>
                Start with a blank page or a starter. Write the thought down before it gets away.
              </p>
            </article>
            <article>
              <Users aria-hidden="true" />
              <h3>Bring your people.</h3>
              <p>
                Invite teammates to edit or view. Work through the plan with everyone looking at the
                same thing.
              </p>
            </article>
            <article>
              <Cloud aria-hidden="true" />
              <h3>Keep building.</h3>
              <p>Move things around, leave feedback, and come back to the work as it grows.</p>
            </article>
          </div>
        </section>
        <section className="home-closing home-section" aria-labelledby="home-closing-title">
          <h2 id="home-closing-title">
            Have an idea?
            <br />
            Give it some room.
          </h2>
          <p>
            Try the canvas above. Move a shape, resize a note, and see how the pieces fit. No
            account needed for a little experimenting.
          </p>
          <a className="home-preview-link" href="#home-preview">
            Try the preview <ArrowUpRight size={19} aria-hidden="true" />
          </a>
        </section>
      </main>
      <footer className="home-footer">
        <div className="home-footer-inner">
          <div className="home-footer-overview">
            <Logo />
            <p>
              An online whiteboard for small teams to sketch, plan, and think together. One shared
              place for the idea and everything it becomes.
            </p>
          </div>
          <nav aria-label="Explore SyncTeam">
            <h2>Explore the canvas</h2>
            <a href="#canvas-features">Drawing and flowcharts</a>
            <a href="#collaboration">Working together</a>
            <a href="#work-recovery">Saving and recovery</a>
            <a href="#getting-started">Getting started</a>
          </nav>
          <div className="home-footer-wordmark" aria-hidden="true">
            syncteam.
          </div>
          <a
            className="home-maker-credit"
            href="https://www.instagram.com/snehadrigaveup/"
            tabIndex={0}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Made with love by Snehadri Nandi. Instagram @snehadrigaveup"
          >
            <span className="home-maker-default" aria-hidden="true">
              <svg
                className="home-pixel-heart"
                viewBox="0 0 16 16"
                shapeRendering="crispEdges"
                focusable="false"
              >
                <path
                  d="M2 3h4v1h1v1h2V4h1V3h4v1h1v5h-1v1h-1v1h-1v1h-1v1h-1v1H9v1H7v-1H6v-1H5v-1H4v-1H3v-1H2V9H1V4h1Z"
                  fill="currentColor"
                />
              </svg>
              <span>made with love by Snehadri Nandi</span>
            </span>
            <span className="home-maker-instagram" aria-hidden="true">
              <svg viewBox="0 0 16 16" shapeRendering="crispEdges" focusable="false">
                <path
                  d="M4 1h8v1h2v2h1v8h-1v2h-2v1H4v-1H2v-2H1V4h1V2h2V1Zm0 2v1H3v8h1v1h8v-1h1V4h-1V3H4ZM6 5h4v1h1v4h-1v1H6v-1H5V6h1V5Zm1 2v2h2V7H7Z"
                  fill="currentColor"
                  fillRule="evenodd"
                />
                <path d="M11 4h1v1h-1Z" fill="currentColor" />
              </svg>
              <span>made with love by @snehadrigaveup</span>
            </span>
          </a>
        </div>
      </footer>
    </div>
  );
}
