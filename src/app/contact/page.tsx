'use client';

import React, { useState } from 'react';
import { Check } from 'lucide-react';
import PublicLegalShell from '@/components/PublicLegalShell';

export default function ContactPage() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !message.trim()) return;
    setSubmitted(true);
  };

  return (
    <PublicLegalShell
      title="Contact"
      subtitle="Questions about Early Access, voice calibration, or workspace data requests."
      updatedLabel="Editorial Studio Support"
    >
      <div className="studio-workbench rounded-xl p-6 space-y-5">
        {submitted ? (
          <div className="space-y-3 py-4">
            <div className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--accent-primary)]">
              <Check className="w-4 h-4" />
              <span>Note recorded for this session</span>
            </div>
            <p className="text-sm text-[var(--ink-secondary)]">
              Thanks, {name.trim() || 'creator'}. Keep a copy of your workspace email (
              <span className="font-mono text-xs text-[var(--ink-primary)]">{email}</span>) handy
              when following up with your workspace administrator.
            </p>
            <button
              type="button"
              onClick={() => {
                setSubmitted(false);
                setMessage('');
              }}
              className="px-4 py-2 rounded-lg studio-control text-xs font-medium hover:opacity-90 studio-transition cursor-pointer"
            >
              Send another note
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="contact-name"
                  className="block text-xs font-medium text-[var(--ink-secondary)]"
                >
                  Name
                </label>
                <input
                  id="contact-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your name"
                  className="w-full px-3 py-2 rounded-lg studio-control text-sm placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
                />
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="contact-email"
                  className="block text-xs font-medium text-[var(--ink-secondary)]"
                >
                  Work Email
                </label>
                <input
                  id="contact-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@domain.com"
                  className="w-full px-3 py-2 rounded-lg studio-control text-sm placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="contact-message"
                className="block text-xs font-medium text-[var(--ink-secondary)]"
              >
                How can we help?
              </label>
              <textarea
                id="contact-message"
                rows={4}
                required
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Share a question about Studio, Buffer connections, or workspace access…"
                className="w-full px-3 py-2 rounded-lg studio-control text-sm placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
              />
            </div>

            <button
              type="submit"
              className="inline-flex items-center justify-center px-5 py-2.5 rounded-lg bg-[var(--accent-button)] hover:bg-[var(--accent-button-hover)] text-white text-xs font-semibold studio-transition cursor-pointer"
            >
              Submit Inquiry
            </button>
          </form>
        )}
      </div>
    </PublicLegalShell>
  );
}
