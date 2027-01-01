import { Link, Navigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { AccountLoadError } from '../components/AccountLoadError'
import { CalendarFragment, EstimatesFragment, ShelfFragment } from '../components/landing/Fragments'
import { HeroCase } from '../components/landing/HeroCase'
import { LandingHeader } from '../components/landing/LandingHeader'
import { ReadingTaste } from '../components/landing/ReadingTaste'
import './landing.css'

/** The public front page. Signed-in users go straight to their library. */
export function LandingPage() {
  const { user, loading, loadFailed } = useAuth()

  if (loading) return null
  if (loadFailed) return <AccountLoadError />
  if (user) return <Navigate to="/shelves" replace />

  return (
    <div className="landing">
      <LandingHeader />

      <section className="landing-hero" aria-labelledby="landing-title">
        <div className="landing-hero-text">
          <h1 id="landing-title">Know how long your next book will take</h1>
          <p className="landing-pitch">
            ShelfLife keeps your books in one library, measures how fast you read, and works out how many days each book
            will take you.
          </p>
          <div className="landing-actions">
            <Link to="/register" className="btn btn-lg">
              Create your library
            </Link>
            <Link to="/login" className="btn btn-lg btn-secondary">
              Log in
            </Link>
          </div>
          <a href="#reading-taste" className="landing-taste-link">
            Test your reading speed on this page
          </a>
        </div>
        <HeroCase />
      </section>

      <section id="reading-taste" className="landing-taste" aria-labelledby="landing-taste-title">
        <div className="landing-wrap landing-taste-inner">
          <div className="landing-taste-text">
            <h2 id="landing-taste-title">How fast do you read?</h2>
            <p>
              Page counts say how long a book is, not how long it will take you. Read one paragraph to see what 300 pages
              means at your pace.
            </p>
            <p className="landing-taste-note">
              This is a rough measure, and nothing you do here is sent or saved. The full test in the app uses a longer
              passage, your own books and the minutes you have each day.
            </p>
          </div>
          <ReadingTaste />
        </div>
      </section>

      <section className="landing-features" aria-labelledby="landing-features-title">
        <div className="landing-wrap">
          <h2 id="landing-features-title">Then plan around the books you own</h2>

          <div className="landing-feature landing-feature-shelf">
            <div className="landing-feature-text">
              <h3>Library</h3>
              <p>
                Your books stand under Reading, Want to read and Finished. Open one to rate it, add notes or see how other
                readers rated it.
              </p>
            </div>
            <ShelfFragment />
          </div>

          <div className="landing-feature-pair">
            <div className="landing-feature">
              <div className="landing-feature-text">
                <h3>Estimates</h3>
                <p>Take the full test and set your minutes a day. Every book in your library gets its own estimate.</p>
              </div>
              <EstimatesFragment />
            </div>
            <div className="landing-feature">
              <div className="landing-feature-text">
                <h3>Calendar</h3>
                <p>Choose a book and a start date. The estimate marks the days until you finish.</p>
              </div>
              <CalendarFragment />
            </div>
          </div>
        </div>
      </section>

      <section className="landing-closing" aria-labelledby="landing-closing-title">
        <div className="landing-wrap landing-closing-inner">
          <h2 id="landing-closing-title">Start with the book you are reading now</h2>
          <Link to="/register" className="btn btn-lg">
            Create your library
          </Link>
        </div>
      </section>

      <footer className="landing-footer">
        <div className="landing-wrap landing-footer-inner">
          <span>ShelfLife, a personal bookshelf and reading planner</span>
          <Link to="/login">Log in</Link>
        </div>
      </footer>
    </div>
  )
}
