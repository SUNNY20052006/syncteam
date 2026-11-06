import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Cloud,
  GitBranch,
  MousePointer2,
  Pencil,
  Plus,
  Shapes,
  StickyNote,
  Type,
  Users,
  WifiOff,
} from 'lucide-react';
import { Logo } from './Logo';
import { InvitationsButton } from './Invitations';
import type { User } from './api';

export function Home({ user, navigate }: { user: User | null; navigate: (path: string) => void }) {
  return (
    <div className="home-page">
      <header className="home-header">
        <button className="home-logo" onClick={() => navigate('/')} aria-label="SyncTeam home">
          <Logo />
        </button>
        <a className="home-about-link" href="#what-is-syncteam">
          A space to think together
        </a>
        <nav className="home-account-actions" aria-label="Account navigation">
          {user ? (
            <>
              <InvitationsButton />
              <button className="home-signin" onClick={() => navigate('/dashboard')}>
                My workspace
              </button>
            </>
          ) : (
            <>
              <button className="home-signin" onClick={() => navigate('/signin')}>
                Sign in
              </button>
              <button className="button secondary" onClick={() => navigate('/signup')}>
                Sign up
              </button>
            </>
          )}
          <button
            className="button primary"
            onClick={() => navigate(user ? '/create' : '/signup?next=%2Fcreate')}
          >
            Create a canvas <Plus size={16} />
          </button>
        </nav>
      </header>
      <main>
        <section className="home-hero" id="what-is-syncteam">
          <div className="home-copy">
            <span className="home-eyebrow">
              <span /> A SHARED SPACE FOR YOUR NEXT BIG IDEA
            </span>
            <h1>
              Think out loud.
              <br />
              Make it{' '}
              <span>
                together
                <svg viewBox="0 0 370 18" aria-hidden="true">
                  <path d="M4 12Q168-5 363 10" />
                </svg>
              </span>
              .
            </h1>
            <p>
              Meet SyncTeam: your team’s shared infinite canvas.
              <br className="home-copy-break" /> Sketch a thought, map a plan, or leave a sticky
              note — and watch the ideas come together in real time.
            </p>
            <div className="home-hero-actions">
              <button
                className="button primary"
                onClick={() => navigate(user ? '/create' : '/signup?next=%2Fcreate')}
              >
                Make room for an idea <ArrowUpRight size={18} />
              </button>
              <a href="#canvas-preview">
                Take a little look <ArrowRight size={16} />
              </a>
            </div>
            <div className="home-reassurance">
              <span>
                <Check size={14} /> Up to 4 editors, in sync
              </span>
              <span>
                <Check size={14} /> Keep creating offline
              </span>
            </div>
          </div>
          <div className="home-visual" id="canvas-preview">
            <div className="home-preview-caption">
              <span className="preview-caption-spark">✧</span> A little messy. A lot of possibility.
            </div>
            <div
              className="home-canvas-preview"
              role="img"
              aria-label="Example SyncTeam canvas with sticky notes, connected flowchart shapes, and teammate cursors"
            >
              <div className="preview-topbar">
                <span>
                  <i /> Our next big thing
                </span>
                <div className="preview-avatars">
                  <i>A</i>
                  <i>J</i>
                  <i>M</i>
                </div>
              </div>
              <div className="preview-board">
                <div className="preview-toolbar" aria-hidden="true">
                  <MousePointer2 />
                  <Pencil />
                  <Type />
                  <Shapes />
                  <StickyNote />
                  <GitBranch />
                </div>
                <span className="preview-board-heading">A spark is all it takes.</span>
                <svg className="preview-flow-lines" viewBox="0 0 620 400" aria-hidden="true">
                  <defs>
                    <marker
                      id="home-arrow"
                      markerWidth="8"
                      markerHeight="8"
                      refX="7"
                      refY="4"
                      orient="auto"
                    >
                      <path d="M0 0L8 4L0 8" fill="none" stroke="#a59ab9" />
                    </marker>
                  </defs>
                  <path d="M205 180H282M397 180H457" markerEnd="url(#home-arrow)" />
                  <path d="M345 228V275H425" markerEnd="url(#home-arrow)" />
                </svg>
                <div className="preview-node preview-start">What if…</div>
                <div className="preview-node preview-plan">Make a plan</div>
                <div className="preview-node preview-make">Let’s try it ✦</div>
                <div className="preview-sticky preview-yellow">
                  Small idea.
                  <br />
                  <strong>Big possibility.</strong>
                  <span>✳</span>
                </div>
                <div className="preview-sticky preview-pink">
                  Less “what now?”
                  <br />
                  More “what’s next?”
                </div>
                <div className="preview-cursor cursor-alex">
                  <MousePointer2 size={22} />
                  <span>Alex</span>
                </div>
                <div className="preview-cursor cursor-jamie">
                  <MousePointer2 size={21} />
                  <span>Jamie</span>
                </div>
                <span className="preview-zoom">
                  − <span>100%</span> +
                </span>
              </div>
            </div>
            <div className="home-visual-note">
              <span>↳</span> Your thoughts. Their ideas. One canvas.
            </div>
          </div>
        </section>
        <section className="home-features" aria-label="What you can do with SyncTeam">
          <article>
            <span className="home-feature-icon feature-lavender">
              <Pencil size={21} />
            </span>
            <div>
              <h2>From scribble to something.</h2>
              <p>
                Draw, write, add shapes, and connect the dots. There’s space for every kind of idea.
              </p>
            </div>
          </article>
          <article>
            <span className="home-feature-icon feature-green">
              <Users size={21} />
            </span>
            <div>
              <h2>Different minds. Same page.</h2>
              <p>
                Invite your people, see their cursors, and build on each other’s thoughts as they
                happen.
              </p>
            </div>
          </article>
          <article>
            <span className="home-feature-icon feature-yellow">
              <WifiOff size={21} />
            </span>
            <div>
              <h2>A little less “did it save?”</h2>
              <p>
                Your work saves automatically. Lose your connection? Keep going — it syncs when
                you’re back.
              </p>
            </div>
          </article>
        </section>
      </main>
      <footer className="home-footer">
        <span>
          <Cloud size={15} /> A little space for big possibilities.
        </span>
        <span>Made for small teams with big ideas.</span>
      </footer>
    </div>
  );
}
