import { formatting } from '../../editor/constants';
import React from 'react';
import { tr } from '../../../lib/locale';
import { flattenBookTree } from '../../../lib/notebooks';
import { parseVimMappings } from '../../../lib/vim-mappings';
import { Field, Section, Toggle } from '../primitives';

export function GeneralTab({ prefs, books, updatePrefs, onAction, switchTab }) {
  return (
    <>
      <Section title={tr('General')}>
        <Field id="language" title={tr('Language')}>
          <select
            aria-label={tr('Language')}
            value={prefs.language || 'system'}
            onChange={(e) => updatePrefs({ language: e.target.value })}
          >
            <option value="system">{tr('Follow system language')}</option>
            <option value="en" lang="en">
              English
            </option>
            <option value="zh-CN" lang="zh-CN">
              简体中文
            </option>
          </select>
        </Field>
        <Field
          id="defaultBook"
          title={tr('Default notebook')}
          hint={tr('Where new notes are filed from All Notes.')}
        >
          <select
            aria-label={tr('Default notebook')}
            value={prefs.defaultBookId || 'inbox'}
            onChange={(e) => updatePrefs({ defaultBookId: e.target.value })}
          >
            {flattenBookTree(books).map(({ book, path }) => (
              <option key={book.id} value={book.id}>
                {path}
              </option>
            ))}
          </select>
        </Field>
      </Section>
      <Section title={tr('Quick access')}>
        {['pinTasks', 'pinDaily', 'showAgentSessions'].map((key, i) => {
          const title = tr(
            ['Pin Task Center to sidebar', 'Pin Daily Note to sidebar', 'Show agent sessions in sidebar'][i],
          );
          return (
            <Field key={key} id={key} title={title}>
              <Toggle text={title} value={!!prefs[key]} change={(v) => updatePrefs({ [key]: v })} />
            </Field>
          );
        })}
        <Field
          id="quickNote"
          title={tr('Global Quick Note')}
          hint={tr('Create a note from any application with ⌘⌥⇧N.')}
        >
          <Toggle
            text={tr('Global Quick Note')}
            value={!!prefs.globalQuickNote}
            change={(v) => updatePrefs({ globalQuickNote: v })}
          />
        </Field>
        <Field
          id="background"
          title={tr('Menu bar background mode')}
          hint={tr('Keep T-Note running in the macOS menu bar when all windows are closed.')}
        >
          <Toggle
            text={tr('Run in background')}
            value={!!prefs.runInBackground}
            change={(v) => updatePrefs({ runInBackground: v })}
          />
        </Field>
        <Field
          id="privacy"
          title={tr('Privacy protection')}
          hint={tr('Hide window contents from screenshots and screen recordings.')}
        >
          <Toggle
            text={tr('Protect window content')}
            value={!!prefs.contentProtection}
            change={(v) => updatePrefs({ contentProtection: v })}
          />
        </Field>
        <div className="fp-actions">
          <button onClick={() => onAction?.('openClipper')}>{tr('Open Web Clipper Folder')}</button>
          <button onClick={() => onAction?.('openData')}>{tr('Open data folder')}</button>
          <button onClick={() => switchTab('Data', 'backup')}>{tr('Backup settings')}</button>
          <button onClick={() => switchTab('Data', 'sync')}>{tr('Sync settings')}</button>
        </div>
      </Section>
    </>
  );
}

const BUILTIN_PALETTES = {
  kanagawa: {
    bg: '#23232b',
    surface: '#2a2a33',
    fg: '#dcd8be',
    heading: '#d27e99',
    link: '#7fb4ca',
    code: '#ffa066',
  },
  light: {
    bg: '#ffffff',
    surface: '#f5f6f8',
    fg: '#26292d',
    heading: '#da297b',
    link: '#13998c',
    code: '#b65112',
  },
  dark: {
    bg: '#0b0b0b',
    surface: '#191919',
    fg: '#e6e6e6',
    heading: '#f174b4',
    link: '#39b6aa',
    code: '#f0ad69',
  },
  system: {
    bg: '#23252d',
    surface: '#323540',
    fg: '#e5e7eb',
    heading: '#e879a9',
    link: '#52b7aa',
    code: '#f0a969',
  },
};

export function ThemesTab({ prefs, plugins, updatePrefs }) {
  return (
    <Section id="theme" title={tr('Interface theme')}>
      <div className="fp-themes">
        {[
          ['kanagawa', 'Kanagawa Wave'],
          ['light', 'Light'],
          ['dark', 'Dark'],
          ['system', 'Follow macOS'],
          ...plugins.filter((x) => x.enabled && x.kind === 'theme').map((x) => [x.id, x.name, x.swatches]),
        ].map(([id, label, swatches]) => {
          const pal = BUILTIN_PALETTES[id] || {
            bg: swatches?.[0] || '#23232b',
            surface: swatches?.[1] || '#2a2a33',
            fg: '#e5e7eb',
            heading: swatches?.[2] || '#d27e99',
            link: swatches?.[2] || '#7fb4ca',
            code: swatches?.[2] || '#ffa066',
          };
          return (
            <button
              aria-pressed={(prefs.theme || 'kanagawa') === id}
              className={'fp-theme ' + id}
              key={id}
              onClick={() => updatePrefs({ theme: id })}
            >
              <div
                className="fp-theme-preview"
                aria-hidden="true"
                style={{ background: pal.bg, color: pal.fg }}
              >
                <div className="fp-theme-rail" style={{ background: pal.surface }}>
                  <span style={{ background: pal.heading }} />
                  <span style={{ background: pal.link }} />
                  <span style={{ background: pal.code }} />
                </div>
                <div className="fp-theme-code">
                  <div style={{ color: pal.heading }}># Heading</div>
                  <div>
                    - [x] <span style={{ color: pal.link }}>[link]</span>
                  </div>
                  <div style={{ color: pal.code }}>`const ok = 1`</div>
                </div>
              </div>
              <span className="fp-theme-name">{plugins.some((p) => p.id === id) ? label : tr(label)}</span>
            </button>
          );
        })}
      </div>
    </Section>
  );
}

export function EditingTab({ prefs, updatePrefs, say, aiEnabled }) {
  return (
    <Section title={tr('Editor')}>
      {['livePreview', 'autoCloseBrackets'].map((key, i) => {
        const title = tr(i ? 'Auto-close brackets and quotes' : 'Live Preview');
        return (
          <Field id={key} key={key} title={title}>
            <Toggle
              text={title}
              value={i ? prefs[key] !== false : !!prefs[key]}
              change={(v) => updatePrefs({ [key]: v })}
            />
          </Field>
        );
      })}
      <Field id="editorFontSize" title={tr('Font size')}>
        <select
          value={prefs.editorFontSize || 13}
          onChange={(e) => updatePrefs({ editorFontSize: Number(e.target.value) })}
        >
          {[11, 12, 13, 14, 15, 16, 18, 20, 22, 24].map((n) => (
            <option value={n} key={n}>
              {n} px
            </option>
          ))}
        </select>
      </Field>
      <Field id="editorLineHeight" title={tr('Line height')}>
        <select
          value={String(prefs.editorLineHeight || 1.5)}
          onChange={(e) => updatePrefs({ editorLineHeight: Number(e.target.value) })}
        >
          {[1.4, 1.5, 1.65, 1.8, 2.0].map((n) => (
            <option value={String(n)} key={n}>
              {n}
            </option>
          ))}
        </select>
      </Field>
      <Field id="tabSize" title={tr('Tab size')}>
        <select
          value={prefs.editorTabSize === 4 ? 4 : 2}
          onChange={(e) => updatePrefs({ editorTabSize: Number(e.target.value) })}
        >
          <option value={2}>{tr('{n} spaces', { n: 2 })}</option>
          <option value={4}>{tr('{n} spaces', { n: 4 })}</option>
        </select>
      </Field>
      <Field title={tr('Bullet list marker')}>
        <select
          value={prefs.bulletListMarker || '-'}
          onChange={(e) => updatePrefs({ bulletListMarker: e.target.value })}
        >
          <option value="-">- (Hyphen)</option>
          <option value="*">* (Asterisk)</option>
          <option value="+">+ (Plus)</option>
        </select>
      </Field>
      <Field id="vim" title={tr('Vim keybindings')}>
        <Toggle
          text={tr('Vim keybindings')}
          value={!!prefs.vimMode}
          change={(v) => updatePrefs({ vimMode: v })}
        />
      </Field>
      {prefs.vimMode && (
        <>
          <Field title={tr('Relative line numbers')}>
            <Toggle
              text={tr('Relative line numbers')}
              value={!!prefs.vimRelativeLineNumbers}
              change={(v) => updatePrefs({ vimRelativeLineNumbers: v })}
            />
          </Field>
          <Field title={tr('Use system clipboard')}>
            <Toggle
              text={tr('Use system clipboard')}
              value={prefs.vimUseSystemClipboard !== false}
              change={(v) => updatePrefs({ vimUseSystemClipboard: v })}
            />
          </Field>
          <label>
            {tr('Vim mappings')}
            <textarea
              className="fp-vim-maps"
              rows={3}
              aria-label={tr('Vim mappings')}
              placeholder={'imap jj <Esc>\nnmap Y y$'}
              defaultValue={prefs.vimMappings || ''}
              onBlur={(e) => {
                if (e.target.value !== (prefs.vimMappings || '')) {
                  try {
                    parseVimMappings(e.target.value);
                    updatePrefs({ vimMappings: e.target.value });
                  } catch (error) {
                    say(error.message);
                  }
                }
              }}
            />
          </label>
        </>
      )}
      <Field id="lineNumbers" title={tr('Line numbers')}>
        <Toggle
          text={tr('Show line numbers')}
          value={prefs.showLineNumbers === true}
          change={(v) => updatePrefs({ showLineNumbers: v })}
        />
      </Field>
      <Field id="readableWidth" title={tr('Wrap long lines')}>
        <Toggle
          text={tr('Wrap long lines')}
          value={prefs.wrapLines !== false}
          change={(v) => updatePrefs({ wrapLines: v })}
        />
      </Field>
      {prefs.wrapLines !== false && (
        <Field title={tr('Unwrap active line')}>
          <Toggle
            text={tr('Keep active line and tables unwrapped while editing')}
            value={!!prefs.unwrapAtCursor}
            change={(v) => updatePrefs({ unwrapAtCursor: v })}
          />
        </Field>
      )}
      <Field title={tr('Inline image previews')}>
        <Toggle
          text={tr('Show inline image previews in the editor')}
          value={prefs.inlineImageWidgets !== false}
          change={(v) => updatePrefs({ inlineImageWidgets: v })}
        />
      </Field>
      <Field title={tr('Scroll past end')}>
        <Toggle
          text={tr('Allow scrolling past the end of a note')}
          value={prefs.scrollPastEnd !== false}
          change={(v) => updatePrefs({ scrollPastEnd: v })}
        />
      </Field>
      <Field title={tr('Invisible characters')}>
        <Toggle
          text={tr('Show invisible whitespace characters')}
          value={!!prefs.showInvisibleChars}
          change={(v) => updatePrefs({ showInvisibleChars: v })}
        />
      </Field>
      <Field title={tr('Trailing whitespace')}>
        <Toggle
          text={tr('Highlight trailing whitespace')}
          value={!!prefs.highlightTrailingWhitespace}
          change={(v) => updatePrefs({ highlightTrailingWhitespace: v })}
        />
      </Field>
      <Field title={tr('Spell check')}>
        <Toggle
          text={tr('Check spelling while typing')}
          value={!!prefs.spellcheck}
          change={(v) => updatePrefs({ spellcheck: v })}
        />
      </Field>
      {aiEnabled && (
        <Field title={tr('Inline AI suggestions')}>
          <Toggle
            text={tr('Automatically suggest next edit when pausing')}
            value={!!prefs.nesTriggerOnIdle}
            change={(v) => updatePrefs({ nesTriggerOnIdle: v })}
          />
        </Field>
      )}
      <details data-setting-id="writing">
        <summary>{tr('Writing Preferences')}</summary>
        {['typewriter', 'paragraphFocus', 'smoothCursor', 'chapterBar'].map((key, i) => {
          const title = tr(
            ['Typewriter mode', 'Focus current paragraph', 'Smooth caret', 'Chapter and progress'][i],
          );
          return (
            <Field key={key} title={title}>
              <Toggle text={title} value={!!prefs[key]} change={(v) => updatePrefs({ [key]: v })} />
            </Field>
          );
        })}
        <Field title={tr('Rich paste')}>
          <select
            value={prefs.pasteMode || 'markdown'}
            onChange={(e) => updatePrefs({ pasteMode: e.target.value })}
          >
            <option value="markdown">{tr('Convert to Markdown')}</option>
            <option value="plain">{tr('Plain text')}</option>
            <option value="clean">{tr('Clean whitespace')}</option>
          </select>
        </Field>
      </details>
      <details data-setting-id="toolbar">
        <summary>{tr('Customize Formatting Toolbar')}</summary>
        {formatting.map(([key, label]) => (
          <Field key={key} title={tr(label)}>
            <Toggle
              text={tr(label)}
              value={!prefs.hiddenTools?.includes(key)}
              change={(v) =>
                updatePrefs({
                  hiddenTools: v
                    ? (prefs.hiddenTools || []).filter((k) => k !== key)
                    : [...(prefs.hiddenTools || []), key],
                })
              }
            />
          </Field>
        ))}
      </details>
    </Section>
  );
}

export function PreviewTab({ prefs, updatePrefs }) {
  return (
    <Section title={tr('Markdown preview')}>
      <Field id="previewFontSize" title={tr('Reading font size')}>
        <select
          value={prefs.previewFontSize || 15}
          onChange={(e) => updatePrefs({ previewFontSize: Number(e.target.value) })}
        >
          {[12, 13, 14, 15, 16, 17, 18, 20, 22, 24].map((n) => (
            <option value={n} key={n}>
              {n} px
            </option>
          ))}
        </select>
      </Field>
    </Section>
  );
}
