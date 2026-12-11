import React from 'react';
import { Github, Instagram } from 'lucide-react';
import { Link } from 'react-router-dom';

export const Footer: React.FC = () => {
  return (
    <footer className="bg-[var(--bg-main)] border-t border-[var(--border-subtle)] pt-10 pb-24 lg:pb-8 mt-auto">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-8 mb-8">

          {/* Brand */}
          <div className="col-span-2 md:col-span-1">
            <Link to="/" className="inline-flex items-center gap-2 group">
              <svg viewBox="0 0 32 32" className="w-5 h-5 text-[var(--text-main)]" fill="none" aria-hidden="true">
                <path d="M7 7L25 25M25 7L7 25" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
                <circle cx="16" cy="16" r="2.2" fill="rgb(var(--primary-color))" />
              </svg>
              <span className="font-display font-bold text-lg tracking-[-0.03em] text-[var(--text-main)]">
                Xainy
              </span>
            </Link>
          </div>

          {/* Browse */}
          <div>
            <h3 className="text-xs font-semibold text-[var(--text-main)] mb-3">
              Browse
            </h3>
            <ul className="space-y-2 text-xs text-[var(--text-muted)]">
              <li><Link to="/" className="hover:text-[var(--text-main)] transition-colors">Home</Link></li>
              <li><Link to="/discover" className="hover:text-[var(--text-main)] transition-colors">Discover</Link></li>
              <li><Link to="/anime" className="hover:text-[var(--text-main)] transition-colors">Anime</Link></li>
              <li><Link to="/livetv" className="hover:text-[var(--text-main)] transition-colors">Live TV</Link></li>
              <li><Link to="/music" className="hover:text-[var(--text-main)] transition-colors">Music</Link></li>
              <li><Link to="/sports" className="hover:text-[var(--text-main)] transition-colors">Sports</Link></li>
              <li><Link to="/library" className="hover:text-[var(--text-main)] transition-colors">Library</Link></li>
            </ul>
          </div>

          {/* Legal */}
          <div>
            <h3 className="text-xs font-semibold text-[var(--text-main)] mb-3">
              Information
            </h3>
            <ul className="space-y-2 text-xs text-[var(--text-muted)]">
              <li><Link to="/dmca" className="hover:text-[var(--text-main)] transition-colors">DMCA Notice</Link></li>
              <li><Link to="/privacy" className="hover:text-[var(--text-main)] transition-colors">Privacy Policy</Link></li>
              <li><Link to="/terms" className="hover:text-[var(--text-main)] transition-colors">Terms of Service</Link></li>
            </ul>
          </div>

          {/* Connect */}
          <div>
            <h3 className="text-xs font-semibold text-[var(--text-main)] mb-3">
              Connect
            </h3>
            <ul className="space-y-2 text-xs text-[var(--text-muted)]">
              <li>
                <a
                  href="https://github.com/anassar12jS"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-[var(--text-main)] transition-colors inline-flex items-center gap-2"
                >
                  <Github className="w-3.5 h-3.5" />
                  <span>GitHub (@anassar12jS)</span>
                </a>
              </li>
              <li>
                <a
                  href="https://instagram.com/xainyx_"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-[var(--text-main)] transition-colors inline-flex items-center gap-2"
                >
                  <Instagram className="w-3.5 h-3.5" />
                  <span>Instagram (@xainyx_)</span>
                </a>
              </li>
            </ul>
          </div>

        </div>

        <div className="border-t border-[var(--border-subtle)] pt-6 flex items-center justify-between text-xs text-[var(--text-muted)]">
          <p>© {new Date().getFullYear()} Xainy</p>
        </div>
      </div>
    </footer>
  );
};
