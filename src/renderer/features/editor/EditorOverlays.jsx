import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { AnimatePresence, useIsPresent } from 'motion/react';
import {
  AlignCenter,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Columns2,
  ExternalLink,
  FilePlus2,
  Hash,
  Link as LinkIcon,
  ListChecks,
  Minus,
  Plus,
  Rows2,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { feedback, tr } from '../../lib/locale';
import { AIInstruction } from '../../components/ControlKeys';
import { Fields } from '../../components/Dialogs';
import { MotionSurface } from '../../components/MotionSurfaces';
import { formatting } from './constants';
import { Button, Menu } from './EditorPrimitives';
import { MediaViewer } from './MediaViewer';
import keys from '../../../shared/keybindings.cjs';

function NoteActionsMenu({ note, readonly, prefs, act, command, close }) {
  const menu = useRef(null);
  const present = useIsPresent();
  const bindings = useMemo(() => keys.catalog(prefs), [prefs]);
  const groups = [
    [
      ['Move to Notebook…', 'move', 'core:move-to-notebook', 'global'],
      ['Duplicate Note', 'duplicate'],
      [note.pinned ? 'Unpin Note' : 'Pin to Top', 'pin'],
    ],
    [
      ['Git project…', 'project'],
      ['Insert decision…', 'insertDecision'],
      ['Copy Note Link', 'copyLink'],
      ...(!note.isDraft && !note.trashed ? [['Copy Note Reference for AI', 'copyAIReference']] : []),
      ['Linked to This Note', 'backlinks'],
      ['Note Connections', 'connections'],
    ],
    [['Revision History…', 'history']],
    [[readonly ? 'Restore to Notebook' : 'Move to Trash', readonly ? 'restore' : 'trash']],
    [
      ['Export Note…', 'export'],
      ['Print…', 'print', 'export-print:print', 'global'],
    ],
  ]
    .map((group) =>
      group.filter(
        ([, name]) =>
          !readonly ||
          (name === 'restore'
            ? !!note.trashed
            : ['copyLink', 'copyAIReference', 'backlinks', 'history', 'export', 'print'].includes(name)),
      ),
    )
    .filter((group) => group.length);

  useLayoutEffect(() => {
    if (present) menu.current?.querySelector('button')?.focus({ preventScroll: true });
  }, [present]);

  function activate(name) {
    if (name === 'backlinks' || name === 'insertDecision') command(name);
    else act(name);
  }

  function navigate(event) {
    if (event.defaultPrevented || event.isComposing) return;
    const stroke = keys.keyEvent(event);
    const action = groups
      .flat()
      .find(
        ([, , commandId, scope]) =>
          commandId && keys.commandBinding(bindings, commandId, scope)?.sequence === stroke,
      );
    if (action) {
      event.preventDefault();
      event.stopPropagation();
      activate(action[1]);
      return;
    }
    const toggle = keys.commandBinding(bindings, 'core:show-editor-action-menu', 'global')?.sequence;
    if (event.key === 'Escape' || event.key === 'Tab' || stroke === toggle) {
      if (event.key !== 'Tab') {
        event.preventDefault();
        event.stopPropagation();
      }
      menu.current?.closest('.fold-editor')?.querySelector('.ed-note-actions-trigger')?.focus();
      close();
      return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const items = [...menu.current.querySelectorAll('[role="menuitem"]')];
    const current = items.indexOf(document.activeElement);
    const index =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? items.length - 1
          : (current + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items[index]?.focus();
  }

  return (
    <Menu
      ref={menu}
      name="actions"
      id="note-actions-menu"
      className="ed-note-actions"
      role="menu"
      aria-label={tr('Note actions')}
      onKeyDown={navigate}
    >
      {groups.map((group, index) => (
        <React.Fragment key={group[0][1]}>
          {index > 0 && <div className="ed-menu-separator" role="separator" />}
          {group.map(([label, name, commandId, scope]) => {
            const sequence = commandId && keys.commandBinding(bindings, commandId, scope)?.sequence;
            return (
              <button key={name} type="button" role="menuitem" tabIndex={-1} onClick={() => activate(name)}>
                <span>{tr(label)}</span>
                {sequence && <kbd aria-hidden="true">{keys.keySymbol(sequence)}</kbd>}
              </button>
            );
          })}
        </React.Fragment>
      ))}
    </Menu>
  );
}

export function EditorMenus({
  note,
  readonly,
  prefs,
  panel,
  setPanel,
  outlineInput,
  setOutlineInput,
  outline,
  backlinks,
  pasted,
  context,
  findQuery,
  setFindQuery,
  findIndex,
  setFindIndex,
  findCount,
  previewCase,
  setPreviewCase,
  previewRegex,
  setPreviewRegex,
  linkForm,
  setLinkForm,
  insertURL,
  goTo,
  openNote,
  formatPasted,
  act,
  command,
  setMedia,
  resizeImage,
  copyAnchor,
  copyImage,
  saveImage,
  followLink,
  copyText,
  extractSelection,
  pastePlainText,
  lookUpSelection,
  speakText,
  stopSpeaking,
  createBrokenLink,
}) {
  return (
    <>
      <AnimatePresence initial={false}>
        {panel === 'outline' && (
          <Menu key="outline" name="outline" width={280}>
            <input
              aria-label={tr('Find a section')}
              autoFocus
              placeholder={tr('Find a heading or task…')}
              value={outlineInput}
              onChange={(e) => setOutlineInput(e.target.value)}
            />
            {outline
              .filter((h) => h.label.toLowerCase().includes(outlineInput.toLowerCase()))
              .map((h) => (
                <button key={h.line} onClick={() => goTo(h.slug || 'L' + h.line)}>
                  {h.task ? <ListChecks /> : <Hash />}
                  {h.label}
                </button>
              ))}
            {!outline.length && <p>{tr('No headings or tasks in this note.')}</p>}
          </Menu>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {panel === 'backlinks' && (
          <Menu key="backlinks" name="outline" width={255}>
            <h4>{tr('Linked to This Note')}</h4>
            {backlinks.length ? (
              backlinks.map((n) => (
                <button
                  key={n.id}
                  onClick={() => {
                    setPanel('');
                    openNote(n.id);
                  }}
                >
                  <LinkIcon />
                  {n.title || tr('Untitled')}
                </button>
              ))
            ) : (
              <p>{tr('No notes link here yet.')}</p>
            )}
          </Menu>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {panel === 'paste' && pasted && (
          <Menu key="paste" name="actions" width={250}>
            <h4>{tr('Pasted link')}</h4>
            <button onClick={() => setPanel('')}>{tr('Keep plain URL')}</button>
            <button className="ed-paste-title-btn" onClick={() => formatPasted(pasted, false)}>
              <span>{tr('Format as Markdown link')}</span>
              {pasted.loadingTitle ? (
                <small>{tr('Fetching title…')}</small>
              ) : pasted.fetchedTitle ? (
                <small title={pasted.fetchedTitle}>{pasted.fetchedTitle}</small>
              ) : null}
            </button>
            {/^https:\/\/github\.com\/[^/]+\/[^/]+\/blob\/.+#L\d+/i.test(pasted.url) && (
              <button onClick={() => formatPasted(pasted, true)}>{tr('Embed GitHub code snippet')}</button>
            )}
          </Menu>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {panel === 'actions' && (
          <NoteActionsMenu
            key="actions"
            note={note}
            readonly={readonly}
            prefs={prefs}
            act={act}
            command={command}
            close={() => setPanel('')}
          />
        )}
      </AnimatePresence>
      {panel === 'context' && context && (
        <div
          role="group"
          aria-label={tr('Context actions')}
          className="ed-menu ed-context"
          style={{ left: context.left, top: context.top }}
        >
          {context.reference && (
            <button onClick={() => act('stableReference', context.reference)}>
              {tr('Copy Stable Passage Link')}
            </button>
          )}
          {context.reference && (
            <button onClick={() => act('copyAIReference', context.reference)}>
              {tr('Copy Selection Reference for AI')}
            </button>
          )}
          {context.type === 'img' && context.img ? (
            <>
              <button
                onClick={() => {
                  setMedia({ ...context.img, zoom: 1 });
                  setPanel('');
                }}
              >
                {tr('Open Image Viewer')}
              </button>
              <button onClick={() => copyImage?.(context.img)}>{tr('Copy Image')}</button>
              <button onClick={() => saveImage?.(context.img)}>{tr('Save Image As…')}</button>
              {!readonly &&
                context.img.original &&
                ['auto', 'small', 'half', 'full'].map((size) => (
                  <button key={size} onClick={() => resizeImage(context.img, size)}>
                    {tr('Image Size ·')} {size[0].toUpperCase() + size.slice(1)}
                  </button>
                ))}
            </>
          ) : context.type === 'link' ? (
            <>
              <button
                onClick={() => {
                  setPanel('');
                  followLink?.(context.href, context.linkText);
                }}
              >
                {tr('Open Link')}
              </button>
              <button onClick={() => copyText?.(context.href)}>{tr('Copy Link Address')}</button>
              {context.brokenId && !readonly && (
                <button onClick={() => createBrokenLink?.(context.brokenId, context.linkText)}>
                  {tr('Create Note from Link')}
                </button>
              )}
            </>
          ) : context.type === 'book' ? (
            <>
              <button
                onClick={() => {
                  setPanel('');
                  act('openBook', { id: context.bookId });
                }}
              >
                {tr('Open Notebook')}
              </button>
              <button
                onClick={() => {
                  setPanel('');
                  act('workspace', { id: context.bookId });
                }}
              >
                {tr('Open as Workspace')}
              </button>
            </>
          ) : context.type === 'editor' || context.type === 'preview' ? (
            <>
              {context.selection?.trim() && (
                <>
                  <button onClick={() => lookUpSelection?.()}>{tr('Look Up Selection')}</button>
                  <button onClick={() => copyText?.(context.selection)}>{tr('Copy')}</button>
                  {context.type === 'editor' && !readonly && (
                    <button
                      onClick={() => {
                        setPanel('');
                        extractSelection?.();
                      }}
                    >
                      {tr('New Note from Selection')}
                    </button>
                  )}
                  <button onClick={() => speakText?.(context.selection)}>{tr('Speak Selection')}</button>
                </>
              )}
              {context.speaking && <button onClick={() => stopSpeaking?.()}>{tr('Stop Speaking')}</button>}
              {context.type === 'editor' && !readonly && (
                <button
                  onClick={() => {
                    setPanel('');
                    pastePlainText?.();
                  }}
                >
                  {tr('Paste as Plain Text')}
                </button>
              )}
            </>
          ) : (
            <>
              <button onClick={() => copyAnchor(context.anchor)}>
                {tr('Copy Note Link to')} {context.anchor.startsWith('L') ? tr('Line') : tr('Section')}
              </button>
              {context.slug && context.slug !== context.anchor && (
                <button onClick={() => copyAnchor(context.slug)}>{tr('Copy Note Link to Section')}</button>
              )}
            </>
          )}
        </div>
      )}
      {panel === 'find' && (
        <div className="ed-findbar preview-find-bar" data-preview="true">
          <Search />
          <input
            autoFocus
            className="field-find-input"
            aria-label={tr('Find in preview')}
            placeholder={tr('Find in preview')}
            value={findQuery}
            onChange={(e) => {
              setFindQuery(e.target.value);
              setFindIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.isComposing || e.keyCode === 229) return;
              if (e.key === 'Enter') setFindIndex((i) => i + (e.shiftKey ? -1 : 1));
            }}
          />
          <small>
            {findCount
              ? (((findIndex % findCount) + findCount) % findCount) + 1 + ' / ' + findCount
              : tr('0 matches')}
          </small>
          <Button label={tr('Match case')} active={previewCase} onClick={() => setPreviewCase(!previewCase)}>
            Aa
          </Button>
          <Button
            label={tr('Use regular expression')}
            active={previewRegex}
            onClick={() => setPreviewRegex(!previewRegex)}
          >
            .*
          </Button>
          <Button label={tr('Previous match')} onClick={() => setFindIndex((i) => i - 1)}>
            <ArrowUp />
          </Button>
          <Button label={tr('Next match')} onClick={() => setFindIndex((i) => i + 1)}>
            <ArrowDown />
          </Button>
          <Button label={tr('Close find')} onClick={() => setPanel('')}>
            <X />
          </Button>
        </div>
      )}
      {linkForm && (
        <Fields
          title="Insert Link"
          fields={[
            { key: 'title', label: 'Link text', value: linkForm.title },
            { key: 'url', label: 'URL', value: linkForm.url, required: true },
          ]}
          submit="Insert"
          onClose={() => setLinkForm(null)}
          onSubmit={insertURL}
        />
      )}
    </>
  );
}

export function EditorDialogs({
  selectionTools,
  linkTool,
  imageTool,
  tableTool,
  mode,
  onFormat,
  onExtractSelection,
  onFollowLink,
  onEditImage,
  onResizeImage,
  onTableAction,
  media,
  setMedia,
  ai,
  setAI,
  runAI,
  acceptAI,
  prefs = {},
  focusEditor,
  message,
  toast,
}) {
  return (
    <>
      {selectionTools && mode !== 'preview' && (
        <div className="ed-format" style={selectionTools} onMouseDown={(e) => e.preventDefault()}>
          {formatting
            .filter(([key]) => !prefs.hiddenTools?.includes(key))
            .map(([name, label, Icon]) => (
              <Button label={tr(label)} key={name} onClick={() => onFormat(name)}>
                <Icon />
              </Button>
            ))}
          {onExtractSelection && (
            <>
              <i className="ed-bar-sep" aria-hidden="true" />
              <Button label={tr('New Note from Selection')} onClick={onExtractSelection}>
                <FilePlus2 />
              </Button>
            </>
          )}
        </div>
      )}
      {linkTool && mode !== 'preview' && (
        <div
          className="ed-context-bar ed-link-bar"
          style={{ top: linkTool.top, left: linkTool.left }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <button type="button" onClick={() => onFollowLink?.(linkTool.url)}>
            <ExternalLink />
            <span>{linkTool.isNote ? tr('Open Note') : tr('Open URL')}</span>
            <kbd>⌘ ↵</kbd>
          </button>
        </div>
      )}
      {imageTool && mode !== 'preview' && (
        <div
          className="ed-context-bar ed-image-bar"
          role="toolbar"
          aria-label={tr('Image size')}
          style={{ top: imageTool.top, left: imageTool.left }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <button type="button" onClick={onEditImage}>
            {tr('Edit Image')}
          </button>
          {[
            ['auto', tr('Auto'), 'auto'],
            ['small', '30%', '30%'],
            ['half', '50%', '50%'],
            ['full', '100%', '100%'],
          ].map(([preset, label, match]) => (
            <button
              key={preset}
              type="button"
              className={imageTool.width === match ? 'active' : ''}
              onClick={() => onResizeImage?.(preset)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {tableTool && mode !== 'preview' && !selectionTools && (
        <div
          className="ed-context-bar ed-table-bar"
          role="toolbar"
          aria-label={tr('Table actions')}
          style={{ top: tableTool.top, left: tableTool.left }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <Button label={tr('Edit Table')} onClick={() => onTableAction('grid')}>
            ▦
          </Button>
          <Button label={tr('Add row')} onClick={() => onTableAction?.('row-add')}>
            <Rows2 />
            <Plus className="ed-sub-icon" />
          </Button>
          <Button label={tr('Delete row')} onClick={() => onTableAction?.('row-remove')}>
            <Rows2 />
            <Minus className="ed-sub-icon" />
          </Button>
          <Button label={tr('Add column')} onClick={() => onTableAction?.('col-add')}>
            <Columns2 />
            <Plus className="ed-sub-icon" />
          </Button>
          <Button label={tr('Delete column')} onClick={() => onTableAction?.('col-remove')}>
            <Columns2 />
            <Minus className="ed-sub-icon" />
          </Button>
          <i className="ed-bar-sep" aria-hidden="true" />
          <Button label={tr('Move row up')} onClick={() => onTableAction?.('row-up')}>
            <ArrowUp />
          </Button>
          <Button label={tr('Move row down')} onClick={() => onTableAction?.('row-down')}>
            <ArrowDown />
          </Button>
          <Button label={tr('Move column left')} onClick={() => onTableAction?.('col-left')}>
            <ArrowLeft />
          </Button>
          <Button label={tr('Move column right')} onClick={() => onTableAction?.('col-right')}>
            <ArrowRight />
          </Button>
          <i className="ed-bar-sep" aria-hidden="true" />
          <Button label={tr('Change column alignment')} onClick={() => onTableAction?.('align')}>
            <AlignCenter />
          </Button>
          <Button label={tr('Format table')} onClick={() => onTableAction?.('format')}>
            <Sparkles />
          </Button>
        </div>
      )}
      <AnimatePresence initial={false}>
        {media && (
          <MediaViewer
            key="media"
            item={media}
            onClose={() => setMedia(null)}
            onError={toast}
            onNotice={toast}
          />
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {ai && (
          <MotionSurface
            key="inline-ai"
            effect="popup"
            className="ed-ai"
            role="dialog"
            aria-label={tr('Inline AI')}
          >
            <header>
              <b>{tr('Edit with AI')}</b>
              <Button label={tr('Close AI')} onClick={() => setAI(null)}>
                <X />
              </Button>
            </header>
            <AIInstruction
              item={ai}
              change={setAI}
              submit={runAI}
              close={() => {
                setAI(null);
                focusEditor();
              }}
            />
            {ai.result === undefined && (
              <div className="ed-ai-presets" aria-label={tr('Prompt presets')}>
                {[
                  'Fix grammar & spelling',
                  'Make concise',
                  'Improve clarity & flow',
                  'Summarize as bullets',
                  'Translate to English',
                  'Translate to Chinese',
                  ...(Array.isArray(prefs.aiPromptPresets) ? prefs.aiPromptPresets : []),
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    disabled={ai.loading}
                    onClick={() => {
                      const next = { ...ai, prompt: preset };
                      setAI(next);
                      runAI(next);
                    }}
                  >
                    {tr(preset)}
                  </button>
                ))}
              </div>
            )}
            <p className="ed-ai-nes-hint">
              {tr('Tip: press ⌥\\ in the editor for inline ghost-text suggestions (Tab to accept).')}
            </p>
            {ai.result !== undefined && <pre>{ai.result || tr('No suggestion')}</pre>}
            {ai.error && <p role="alert">{feedback(ai.error)}</p>}
            {ai.result !== undefined ? (
              <button disabled={!ai.result} onClick={acceptAI}>
                {tr('Accept')}
              </button>
            ) : (
              <button disabled={ai.loading || !ai.prompt.trim()} onClick={() => runAI(ai)}>
                {ai.loading ? (
                  <span>
                    {tr('Working')}
                    <span aria-hidden="true" className="motion-dots">
                      <span>.</span>
                      <span>.</span>
                      <span>.</span>
                    </span>
                  </span>
                ) : (
                  tr('Generate')
                )}
              </button>
            )}
          </MotionSurface>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {message && (
          <MotionSurface key="message" effect="message" className="ed-toast" role="status">
            {feedback(message)}
          </MotionSurface>
        )}
      </AnimatePresence>
    </>
  );
}
