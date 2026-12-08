function seed(lib, language = 'en') {
  const zh = language === 'zh-CN';
  const { prefs, notes, books } = lib.load();
  if (prefs.initialized) return;
  lib.command('prefs.set', { key: 'initialized', value: true });
  if (notes.length || books.length > 1) return;
  const book = lib.command('book.create', { name: zh ? '第一个笔记本' : 'First Notebook' });
  const guide = lib.command('tag.create', { name: zh ? '指南' : 'Guide', color: '#63a6b4' });
  const reading = lib.command('tag.create', { name: 'Markdown', color: '#ac91cc' });
  const example = lib.command('note.create', {
    title: zh ? 'Markdown 速查' : 'Markdown reference',
    bookId: book.id,
    tagIds: [reading.id],
    body: zh
      ? '# Markdown 速查\n\n## 代码块\n\n```js\nconst notebook = { name: "第一个笔记本" };\nconsole.log(notebook.name);\n```\n\n## 清单\n\n- [x] 创建笔记本\n- [ ] 链接一篇笔记\n\n## 表格\n\n| 视图 | 快捷键 |\n| --- | --- |\n| 预览 | ⌘ E |\n| 分屏 | ⌘ P |\n\n## 图表\n\n```mermaid\nflowchart LR\n  草稿 --> 审阅 --> 完成\n```'
      : '# Markdown reference\n\n## Code blocks\n\n```js\nconst notebook = { name: "First Notebook" };\nconsole.log(notebook.name);\n```\n\n## Checklist\n\n- [x] Create a notebook\n- [ ] Link a note\n\n## Tables\n\n| View | Shortcut |\n| --- | --- |\n| Preview | ⌘ E |\n| Side by side | ⌘ P |\n\n## Diagrams\n\n```mermaid\nflowchart LR\n  Draft --> Review --> Done\n```',
  });
  lib.command('note.create', {
    title: zh ? '项目笔记' : 'Project notes',
    bookId: book.id,
    status: 'active',
    body: zh
      ? '## 下一步\n\n- [ ] 收集项目需求\n- [ ] 拟定实施计划\n- [ ] 记录已做的决定'
      : '## Next steps\n\n- [ ] Collect project requirements\n- [ ] Draft a short implementation plan\n- [ ] Record the decisions',
  });
  lib.command('note.create', {
    title: zh ? '欢迎使用 T-Note' : 'Welcome to T-Note',
    bookId: 'inbox',
    tagIds: [guide.id],
    body: zh
      ? '## 入门指南\n\nT-Note 将 Markdown 笔记保存在这台 Mac 上。在侧栏选择一个笔记本，按 **⌘ N** 即可开始写作。\n\n### 写作与预览\n\n按 **⌘ E** 可切换编辑和预览，按 **⌘ P** 可左右对照。\n\n- [x] 打开第一篇笔记\n- [ ] 为项目创建笔记本\n- [ ] 添加图片或代码块\n\n### 关联笔记\n\n输入 `[[` 可链接另一篇笔记，也可以打开 [Markdown 速查](t-note://note/' +
        example.id +
        ')。'
      : '## Getting started\n\nT-Note keeps your Markdown notes on this Mac. Choose a notebook in the sidebar, then press **⌘ N** to start writing.\n\n### Write and preview\n\nSwitch between the editor and the rendered note with **⌘ E**, or use **⌘ P** to see both side by side.\n\n- [x] Open your first note\n- [ ] Create a notebook for a project\n- [ ] Add an image or a code block\n\n### Connect your notes\n\nType `[[` to link another note, or open the [Markdown reference](t-note://note/' +
        example.id +
        ').',
  });
}
module.exports = { seed };
