import Highlight from '@tiptap/extension-highlight'
import Placeholder from '@tiptap/extension-placeholder'
import TaskItem from '@tiptap/extension-task-item'
import TaskList from '@tiptap/extension-task-list'
import { EditorContent, useEditor, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Bold, Code, Heading1, Heading2, Highlighter, Italic, Link2, List, ListChecks, ListOrdered, Minus, Quote, Redo, Strikethrough, Undo } from 'lucide-react'
import { useEffect } from 'react'
import { cn } from '../lib/utils'

export function RichEditor({ value, onChange, placeholder = 'Start writing…', docKey }: { value: string; onChange: (html: string) => void; placeholder?: string; docKey: string | number }) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ link: { openOnClick: false, autolink: true } }),
      Placeholder.configure({ placeholder }),
      TaskList, TaskItem.configure({ nested: true }), Highlight,
    ],
    content: value,
    editorProps: { attributes: { class: 'prose-lifeos focus:outline-none' } },
    onUpdate: ({ editor }) => onChange(editor.getHTML()),
  }, [docKey])

  useEffect(() => () => editor?.destroy(), [editor])
  if (!editor) return null
  return (
    <div>
      <Toolbar editor={editor} />
      <div className="px-1 py-3"><EditorContent editor={editor} /></div>
    </div>
  )
}

function Toolbar({ editor }: { editor: Editor }) {
  const B = ({ on, active, children, label }: { on: () => void; active?: boolean; children: React.ReactNode; label: string }) => (
    <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={on} title={label} aria-label={label}
      className={cn('rounded-md p-1.5 text-muted transition hover:bg-elevated hover:text-fg', active && 'bg-accent/15 text-accent')}>{children}</button>
  )
  const c = () => editor.chain().focus()
  const i = 'h-4 w-4'
  return (
    <div className="sticky top-0 z-10 flex flex-wrap items-center gap-0.5 border-b border-line/60 bg-surface/90 py-1.5 backdrop-blur">
      <B label="Heading 1" on={() => c().toggleHeading({ level: 1 }).run()} active={editor.isActive('heading', { level: 1 })}><Heading1 className={i} /></B>
      <B label="Heading 2" on={() => c().toggleHeading({ level: 2 }).run()} active={editor.isActive('heading', { level: 2 })}><Heading2 className={i} /></B>
      <span className="mx-1 h-5 w-px bg-line" />
      <B label="Bold" on={() => c().toggleBold().run()} active={editor.isActive('bold')}><Bold className={i} /></B>
      <B label="Italic" on={() => c().toggleItalic().run()} active={editor.isActive('italic')}><Italic className={i} /></B>
      <B label="Strikethrough" on={() => c().toggleStrike().run()} active={editor.isActive('strike')}><Strikethrough className={i} /></B>
      <B label="Highlight" on={() => c().toggleHighlight().run()} active={editor.isActive('highlight')}><Highlighter className={i} /></B>
      <B label="Inline code" on={() => c().toggleCode().run()} active={editor.isActive('code')}><Code className={i} /></B>
      <B label="Link" on={() => { const url = prompt('Link URL', editor.getAttributes('link').href ?? 'https://'); if (url === null) return; if (!url) c().unsetLink().run(); else c().extendMarkRange('link').setLink({ href: url }).run() }} active={editor.isActive('link')}><Link2 className={i} /></B>
      <span className="mx-1 h-5 w-px bg-line" />
      <B label="Bullet list" on={() => c().toggleBulletList().run()} active={editor.isActive('bulletList')}><List className={i} /></B>
      <B label="Numbered list" on={() => c().toggleOrderedList().run()} active={editor.isActive('orderedList')}><ListOrdered className={i} /></B>
      <B label="Checklist" on={() => c().toggleTaskList().run()} active={editor.isActive('taskList')}><ListChecks className={i} /></B>
      <B label="Quote" on={() => c().toggleBlockquote().run()} active={editor.isActive('blockquote')}><Quote className={i} /></B>
      <B label="Code block" on={() => c().toggleCodeBlock().run()} active={editor.isActive('codeBlock')}><span className="font-mono text-[11px]">{'{}'}</span></B>
      <B label="Divider" on={() => c().setHorizontalRule().run()}><Minus className={i} /></B>
      <span className="mx-1 h-5 w-px bg-line" />
      <B label="Undo" on={() => c().undo().run()}><Undo className={i} /></B>
      <B label="Redo" on={() => c().redo().run()}><Redo className={i} /></B>
    </div>
  )
}
