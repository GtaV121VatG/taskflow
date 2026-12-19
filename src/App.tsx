import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCorners,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { useDroppable } from '@dnd-kit/core'
import { CSS } from '@dnd-kit/utilities'
import {
  Activity, Bell, CalendarDays, Check, CheckCheck,
  ChevronDown, CircleHelp, Clock3, Command, Filter, LayoutDashboard,
  ListTodo, LoaderCircle, LogOut, MessageCircle, Plus,
  Search, Settings2, Sparkles, Tag, Trash2, Users, X,
} from 'lucide-react'
import { isSupabaseConfigured, supabase } from './lib/supabase'

type Status = 'todo' | 'in_progress' | 'in_review' | 'done'
type Priority = 'low' | 'normal' | 'high'
type Task = {
  id: string
  user_id: string
  title: string
  description: string | null
  status: Status
  priority: Priority
  due_date: string | null
  assignee_id: string | null
  position: number
  created_at: string
  updated_at: string
  labels: Label[]
  comments_count: number
}
type Label = { id: string; name: string; color: string }
type Member = { id: string; name: string; color: string }
type Comment = { id: string; content: string; created_at: string; user_id: string }
type ActivityItem = { id: string; action: string; details: Record<string, unknown>; created_at: string }
type TaskDraft = { title: string; description: string; status: Status; priority: Priority; due_date: string; assignee_id: string; label_ids: string[] }

const columns: { id: Status; title: string; color: string; soft: string }[] = [
  { id: 'todo', title: 'To do', color: '#94a3b8', soft: 'slate' },
  { id: 'in_progress', title: 'In progress', color: '#5285f5', soft: 'blue' },
  { id: 'in_review', title: 'In review', color: '#9270e8', soft: 'violet' },
  { id: 'done', title: 'Done', color: '#24a879', soft: 'green' },
]

const priorityMeta: Record<Priority, { label: string; className: string }> = {
  low: { label: 'Low', className: 'priority-low' },
  normal: { label: 'Normal', className: 'priority-normal' },
  high: { label: 'High', className: 'priority-high' },
}

const blankDraft = (): TaskDraft => ({
  title: '', description: '', status: 'todo', priority: 'normal', due_date: '', assignee_id: '', label_ids: [],
})

function dateLabel(value: string | null) {
  if (!value) return 'No due date'
  const date = new Date(`${value}T12:00:00`)
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

function isOverdue(value: string | null, status: Status) {
  return Boolean(value && status !== 'done' && new Date(`${value}T23:59:59`) < new Date())
}

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || 'G'
}

function App() {
  const [userId, setUserId] = useState('')
  const [memberId, setMemberId] = useState('')
  const [memberName, setMemberName] = useState('Guest User')
  const [tasks, setTasks] = useState<Task[]>([])
  const [members, setMembers] = useState<Member[]>([])
  const [labels, setLabels] = useState<Label[]>([])
  const [comments, setComments] = useState<Comment[]>([])
  const [activity, setActivity] = useState<ActivityItem[]>([])
  const [selectedTask, setSelectedTask] = useState<Task | null>(null)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [draft, setDraft] = useState<TaskDraft>(blankDraft())
  const [editingId, setEditingId] = useState<string | null>(null)
  const [modal, setModal] = useState<'task' | 'details' | 'labels' | null>(null)
  const [activeNav, setActiveNav] = useState('Board')
  const [search, setSearch] = useState('')
  const [priorityFilter, setPriorityFilter] = useState<Priority | 'all'>('all')
  const [labelFilter, setLabelFilter] = useState('all')
  const [showFilters, setShowFilters] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [commentText, setCommentText] = useState('')
  const [newLabel, setNewLabel] = useState('')
  const [newLabelColor, setNewLabelColor] = useState('#7187e8')

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 7 } }))

  const loadWorkspace = useCallback(async (uid: string) => {
    if (!supabase) return
    const [taskResult, memberResult, labelResult] = await Promise.all([
      supabase.from('tasks').select('*').eq('user_id', uid).order('position', { ascending: true }),
      supabase.from('team_members').select('id,name,color').eq('user_id', uid).order('created_at'),
      supabase.from('labels').select('id,name,color').eq('user_id', uid).order('name'),
    ])
    if (taskResult.error) throw taskResult.error
    if (memberResult.error) throw memberResult.error
    if (labelResult.error) throw labelResult.error
    const rawTasks = taskResult.data ?? []
    const taskIds = rawTasks.map((task) => task.id)
    const [taskLabelResult, commentResult] = taskIds.length
      ? await Promise.all([
          supabase.from('task_labels').select('task_id,label_id').eq('user_id', uid).in('task_id', taskIds),
          supabase.from('task_comments').select('task_id').eq('user_id', uid).in('task_id', taskIds),
        ])
      : [{ data: [], error: null }, { data: [], error: null }]
    if (taskLabelResult.error) throw taskLabelResult.error
    if (commentResult.error) throw commentResult.error
    const labelRows = labelResult.data ?? []
    const labelsById = new Map(labelRows.map((label) => [label.id, label]))
    const labelLinks = taskLabelResult.data ?? []
    const commentRows = commentResult.data ?? []
    setLabels(labelRows)
    setMembers(memberResult.data ?? [])
    setTasks(rawTasks.map((task) => ({
      ...task,
      labels: labelLinks.filter((link) => link.task_id === task.id).map((link) => labelsById.get(link.label_id)).filter(Boolean) as Label[],
      comments_count: commentRows.filter((comment) => comment.task_id === task.id).length,
    })) as Task[])
  }, [])

  useEffect(() => {
    let mounted = true
    async function initialize() {
      if (!supabase) {
        setLoading(false)
        return
      }
      try {
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
        if (sessionError) throw sessionError
        let user = sessionData.session?.user
        if (!user) {
          const { data, error: authError } = await supabase.auth.signInAnonymously()
          if (authError) throw authError
          user = data.user ?? undefined
        }
        if (!user) throw new Error('Unable to create a guest session.')
        if (!mounted) return
        setUserId(user.id)
        const { data: existingMember, error: memberError } = await supabase
          .from('team_members').select('id,name').eq('user_id', user.id).limit(1).maybeSingle()
        if (memberError) throw memberError
        let currentMember = existingMember
        if (!currentMember) {
          const { data, error: insertError } = await supabase
            .from('team_members').insert({ user_id: user.id, name: 'Guest User', color: '#6477df' }).select('id,name').single()
          if (insertError) throw insertError
          currentMember = data
        }
        if (!mounted) return
        setMemberId(currentMember.id)
        setMemberName(currentMember.name)
        await loadWorkspace(user.id)
      } catch (caught) {
        if (mounted) setError(caught instanceof Error ? caught.message : 'Unable to load your workspace.')
      } finally {
        if (mounted) setLoading(false)
      }
    }
    initialize()
    return () => { mounted = false }
  }, [loadWorkspace])

  const loadTaskDetails = useCallback(async (task: Task) => {
    if (!supabase || !userId) return
    setSelectedTask(task)
    setModal('details')
    const [commentResult, activityResult] = await Promise.all([
      supabase.from('task_comments').select('id,content,created_at,user_id').eq('task_id', task.id).eq('user_id', userId).order('created_at'),
      supabase.from('task_activity').select('id,action,details,created_at').eq('task_id', task.id).eq('user_id', userId).order('created_at', { ascending: false }).limit(12),
    ])
    if (commentResult.error || activityResult.error) {
      setError(commentResult.error?.message ?? activityResult.error?.message ?? 'Unable to load task details.')
      return
    }
    setComments(commentResult.data ?? [])
    setActivity(activityResult.data ?? [])
  }, [userId])

  const myTasks = useMemo(() => tasks.filter((task) => Boolean(memberId) && task.assignee_id === memberId), [tasks, memberId])
  const scopedTasks = activeNav === 'My Tasks' ? myTasks : tasks

  const filteredTasks = useMemo(() => scopedTasks.filter((task) => {
    const matchesSearch = `${task.title} ${task.description ?? ''} ${task.labels.map((label) => label.name).join(' ')}`.toLowerCase().includes(search.toLowerCase())
    const matchesPriority = priorityFilter === 'all' || task.priority === priorityFilter
    const matchesLabel = labelFilter === 'all' || task.labels.some((label) => label.id === labelFilter)
    return matchesSearch && matchesPriority && matchesLabel
  }), [scopedTasks, search, priorityFilter, labelFilter])

  const stats = useMemo(() => ({
    total: scopedTasks.length,
    active: scopedTasks.filter((task) => task.status === 'in_progress').length,
    review: scopedTasks.filter((task) => task.status === 'in_review').length,
    done: scopedTasks.filter((task) => task.status === 'done').length,
  }), [scopedTasks])

  const writeActivity = async (taskId: string, action: string, details: Record<string, unknown>) => {
    if (!supabase || !userId) return
    const { error: activityError } = await supabase.from('task_activity').insert({ task_id: taskId, user_id: userId, action, details })
    if (activityError) setNotice('Task saved, but its activity entry could not be recorded.')
  }

  const saveTask = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase || !userId || !draft.title.trim()) return
    setSaving(true)
    setError('')
    try {
      const payload = {
        title: draft.title.trim(),
        description: draft.description.trim() || null,
        status: draft.status,
        priority: draft.priority,
        due_date: draft.due_date || null,
        assignee_id: draft.assignee_id || null,
        position: editingId ? tasks.find((task) => task.id === editingId)?.position ?? tasks.length : tasks.length,
      }
      let taskId = editingId
      if (editingId) {
        const { error: updateError } = await supabase.from('tasks').update(payload).eq('id', editingId).eq('user_id', userId)
        if (updateError) throw updateError
      } else {
        const { data, error: insertError } = await supabase.from('tasks').insert({ ...payload, user_id: userId }).select('id').single()
        if (insertError) throw insertError
        taskId = data.id
      }
      if (!taskId) throw new Error('The task could not be identified.')
      const { error: clearError } = await supabase.from('task_labels').delete().eq('task_id', taskId).eq('user_id', userId)
      if (clearError) throw clearError
      if (draft.label_ids.length) {
        const { error: linkError } = await supabase.from('task_labels').insert(draft.label_ids.map((labelId) => ({ task_id: taskId, label_id: labelId, user_id: userId })))
        if (linkError) throw linkError
      }
      await writeActivity(taskId, editingId ? 'task_updated' : 'task_created', { title: payload.title })
      await loadWorkspace(userId)
      setModal(null)
      setEditingId(null)
      setDraft(blankDraft())
      setNotice(editingId ? 'Task updated successfully.' : 'Task created successfully.')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to save this task.')
    } finally {
      setSaving(false)
    }
  }

  const openNewTask = (status: Status = 'todo') => {
    setEditingId(null)
    setDraft({ ...blankDraft(), status, assignee_id: activeNav === 'My Tasks' ? memberId : '' })
    setError('')
    setModal('task')
  }

  const openEditTask = (task: Task) => {
    setEditingId(task.id)
    setDraft({
      title: task.title,
      description: task.description ?? '',
      status: task.status,
      priority: task.priority,
      due_date: task.due_date ?? '',
      assignee_id: task.assignee_id ?? '',
      label_ids: task.labels.map((label) => label.id),
    })
    setError('')
    setModal('task')
  }

  const updateStatus = async (taskId: string, status: Status) => {
    if (!supabase || !userId) return
    const previous = tasks.find((task) => task.id === taskId)
    if (!previous || previous.status === status) return
    setTasks((current) => current.map((task) => task.id === taskId ? { ...task, status } : task))
    const { error: updateError } = await supabase.from('tasks').update({ status }).eq('id', taskId).eq('user_id', userId)
    if (updateError) {
      setTasks((current) => current.map((task) => task.id === taskId ? { ...task, status: previous.status } : task))
      setError(updateError.message)
      return
    }
    await writeActivity(taskId, 'status_changed', { from: previous.status, to: status })
    setNotice(`Moved task to ${columns.find((column) => column.id === status)?.title}.`)
  }

  const onDragStart = (event: DragStartEvent) => setActiveId(String(event.active.id))

  const onDragEnd = (event: DragEndEvent) => {
    setActiveId(null)
    const { active, over } = event
    if (!over) return
    const taskId = String(active.id)
    const target = String(over.id)
    const destination = columns.some((column) => column.id === target)
      ? target as Status
      : tasks.find((task) => task.id === target)?.status
    if (destination) updateStatus(taskId, destination)
  }

  const deleteTask = async (task: Task) => {
    if (!supabase || !userId) return
    const confirmed = window.confirm(`Delete “${task.title}”? This cannot be undone.`)
    if (!confirmed) return
    const { error: deleteError } = await supabase.from('tasks').delete().eq('id', task.id).eq('user_id', userId)
    if (deleteError) {
      setError(deleteError.message)
      return
    }
    setTasks((current) => current.filter((item) => item.id !== task.id))
    setModal(null)
    setSelectedTask(null)
    setNotice('Task deleted.')
  }

  const addComment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase || !selectedTask || !userId || !commentText.trim()) return
    const content = commentText.trim()
    const { error: insertError } = await supabase.from('task_comments').insert({ task_id: selectedTask.id, user_id: userId, content })
    if (insertError) {
      setError(insertError.message)
      return
    }
    setCommentText('')
    const { data } = await supabase.from('task_comments').select('id,content,created_at,user_id').eq('task_id', selectedTask.id).eq('user_id', userId).order('created_at')
    setComments(data ?? [])
    setTasks((current) => current.map((task) => task.id === selectedTask.id ? { ...task, comments_count: task.comments_count + 1 } : task))
    await writeActivity(selectedTask.id, 'comment_added', { preview: content.slice(0, 80) })
  }

  const createLabel = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase || !userId || !newLabel.trim()) return
    const { error: insertError } = await supabase.from('labels').insert({ user_id: userId, name: newLabel.trim(), color: newLabelColor })
    if (insertError) {
      setError(insertError.message)
      return
    }
    setNewLabel('')
    const { data } = await supabase.from('labels').select('id,name,color').eq('user_id', userId).order('name')
    setLabels(data ?? [])
    setNotice('Label created.')
  }

  const signOut = async () => {
    if (!supabase) return
    await supabase.auth.signOut()
    window.location.reload()
  }

  const activeTask = tasks.find((task) => task.id === activeId) ?? null
  const assignedMember = (id: string | null) => members.find((member) => member.id === id)

  if (!isSupabaseConfigured) {
    return <SetupScreen />
  }

  if (loading) {
    return <div className="loading-screen"><div className="brand-mark"><Command size={22} /></div><LoaderCircle className="spin" size={22} /><p>Preparing your workspace</p></div>
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-row"><div className="brand-mark"><Command size={20} /></div><div><div className="brand-name">TaskFlow</div><div className="brand-caption">WORKSPACE</div></div></div>
        <div className="workspace-switch"><span className="workspace-avatar">T</span><span className="workspace-copy"><strong>Personal workspace</strong><small>Free plan</small></span></div>
        <div className="sidebar-label">WORKSPACE</div>
        <nav className="sidebar-nav">
          <button className={activeNav === 'Board' ? 'nav-item active' : 'nav-item'} onClick={() => setActiveNav('Board')}><LayoutDashboard size={18} />Board<span className="nav-count">{tasks.length}</span></button>
          <button className={activeNav === 'My Tasks' ? 'nav-item active' : 'nav-item'} onClick={() => setActiveNav('My Tasks')}><ListTodo size={18} />My tasks<span className="nav-count">{myTasks.length}</span></button>
          <button className={activeNav === 'Activity' ? 'nav-item active' : 'nav-item'} onClick={() => setActiveNav('Activity')}><Activity size={18} />Activity</button>
          <button className={activeNav === 'Team' ? 'nav-item active' : 'nav-item'} onClick={() => setActiveNav('Team')}><Users size={18} />Team</button>
        </nav>
        <div className="sidebar-bottom">
          <button className="nav-item" onClick={() => setModal('labels')}><Tag size={18} />Manage labels</button>
          <button className="nav-item" onClick={() => setNotice('Workspace settings will be available in a future update.')}><Settings2 size={18} />Settings</button>
          <button className="nav-item" onClick={() => setNotice('Help documentation is coming soon.')}><CircleHelp size={18} />Help center</button>
          <div className="profile-card"><div className="profile-avatar">{initials(memberName)}</div><div className="profile-copy"><strong>{memberName}</strong><small>Guest account</small></div><button className="icon-button tiny" aria-label="Sign out" onClick={signOut}><LogOut size={15} /></button></div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumb"><span>Workspace</span><span className="crumb-divider">/</span><strong>{activeNav}</strong></div>
          <div className="topbar-actions">
            <label className="search-box"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search tasks..." /><kbd>⌘ K</kbd></label>
            <button className="icon-button notification-button" aria-label="Notifications" onClick={() => setNotice('You are all caught up.')}><Bell size={18} /><i /></button>
            <button className="primary-button" onClick={() => openNewTask()}><Plus size={17} />New task</button>
          </div>
        </header>

        <div className="page-content">
          {error && <div className="alert error-alert"><span>{error}</span><button onClick={() => setError('')} aria-label="Dismiss"><X size={16} /></button></div>}
          {notice && <div className="alert success-alert"><Check size={15} /><span>{notice}</span><button onClick={() => setNotice('')} aria-label="Dismiss"><X size={16} /></button></div>}

          {activeNav === 'Team' ? (
            <section className="content-panel"><div className="section-heading"><div><div className="eyebrow">PEOPLE</div><h1>Your team</h1><p>People in this workspace.</p></div></div><div className="member-grid">{members.map((member) => <div className="member-card" key={member.id}><div className="member-avatar" style={{ background: member.color }}>{initials(member.name)}</div><div><strong>{member.name}</strong><span>{member.id === memberId ? 'You · Guest account' : 'Workspace member'}</span></div></div>)}</div></section>
          ) : activeNav === 'Activity' ? (
            <ActivityView tasks={tasks} onOpen={loadTaskDetails} />
          ) : (
            <>
              <section className="welcome-section">
                <div><div className="eyebrow"><Sparkles size={13} /> YOUR PRODUCTIVITY HUB</div><h1>Good to see you, {memberName.split(' ')[0]}.</h1><p>Keep your projects moving forward, one task at a time.</p></div>
                <div className="stats-grid"><StatCard label="Total tasks" value={stats.total} icon={<ListTodo size={16} />} /><StatCard label="In progress" value={stats.active} icon={<Clock3 size={16} />} tone="blue" /><StatCard label="In review" value={stats.review} icon={<Activity size={16} />} tone="violet" /><StatCard label="Completed" value={stats.done} icon={<CheckCheck size={16} />} tone="green" /></div>
              </section>

              <div className="board-toolbar"><div><h2>{activeNav === 'My Tasks' ? 'My tasks' : 'Project board'}</h2><p>{activeNav === 'My Tasks' ? 'Tasks assigned to you.' : 'Plan, prioritize, and keep every task on track.'}</p></div><div className="toolbar-right"><button className={showFilters ? 'secondary-button selected' : 'secondary-button'} onClick={() => setShowFilters((value) => !value)}><Filter size={15} />Filters{priorityFilter !== 'all' || labelFilter !== 'all' ? <span className="filter-dot" /> : null}</button><button className="secondary-button" onClick={() => setModal('labels')}><Tag size={15} />Labels</button></div></div>
              {showFilters && <div className="filter-panel"><label>Priority<select value={priorityFilter} onChange={(event) => setPriorityFilter(event.target.value as Priority | 'all')}><option value="all">All priorities</option><option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option></select></label><label>Label<select value={labelFilter} onChange={(event) => setLabelFilter(event.target.value)}><option value="all">All labels</option>{labels.map((label) => <option key={label.id} value={label.id}>{label.name}</option>)}</select></label><button className="text-button" onClick={() => { setPriorityFilter('all'); setLabelFilter('all') }}>Clear filters</button></div>}

              <DndContext sensors={sensors} collisionDetection={closestCorners} onDragStart={onDragStart} onDragEnd={onDragEnd}>
                <div className="kanban-board">
                  {columns.map((column) => {
                    const columnTasks = filteredTasks.filter((task) => task.status === column.id).sort((a, b) => a.position - b.position)
                    return <DroppableColumn className="kanban-column" id={column.id} key={column.id}>
                      <div className="column-heading"><div className="column-title-wrap"><span className="column-dot" style={{ background: column.color }} /><h3>{column.title}</h3><span className="column-count">{columnTasks.length}</span></div><button className="icon-button tiny" aria-label={`Add task to ${column.title}`} onClick={() => openNewTask(column.id)}><Plus size={17} /></button></div>
                      <SortableContext items={columnTasks.map((task) => task.id)} strategy={verticalListSortingStrategy}>
                        <div className="task-list" id={column.id}>
                          {columnTasks.map((task) => <SortableTaskCard key={task.id} task={task} member={assignedMember(task.assignee_id)} onOpen={() => loadTaskDetails(task)} />)}
                          {columnTasks.length === 0 && <div className="empty-column">Drop a task here or add a new one</div>}
                        </div>
                      </SortableContext>
                      <button className="add-task-inline" onClick={() => openNewTask(column.id)}><Plus size={15} />Add a task</button>
                    </DroppableColumn>
                  })}
                </div>
                <DragOverlay>{activeTask ? <TaskCard task={activeTask} member={assignedMember(activeTask.assignee_id)} overlay /> : null}</DragOverlay>
              </DndContext>
              {filteredTasks.length === 0 && (activeNav === 'My Tasks' && myTasks.length === 0
                ? <div className="no-results"><ListTodo size={20} /><strong>Nothing assigned to you yet</strong><span>Create a task here, or assign yourself when you edit one on the board.</span><button className="primary-button" onClick={() => openNewTask()}><Plus size={17} />New task</button></div>
                : <div className="no-results"><Search size={20} /><strong>No tasks found</strong><span>Try changing your search or filters.</span></div>)}
            </>
          )}
        </div>
      </main>

      {modal === 'task' && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setModal(null) }}><section className="modal-card"><div className="modal-header"><div><div className="eyebrow">TASK DETAILS</div><h2>{editingId ? 'Edit task' : 'Create a task'}</h2><p>Give your work a clear next step.</p></div><button className="icon-button" onClick={() => setModal(null)} aria-label="Close"><X size={19} /></button></div><form onSubmit={saveTask} className="task-form"><label className="form-field full"><span>Task title <b>*</b></span><input autoFocus required maxLength={160} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} placeholder="What needs to get done?" /></label><label className="form-field full"><span>Description</span><textarea rows={3} maxLength={2000} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} placeholder="Add context, details, or helpful links..." /></label><label className="form-field"><span>Status</span><select value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value as Status })}>{columns.map((column) => <option key={column.id} value={column.id}>{column.title}</option>)}</select></label><label className="form-field"><span>Priority</span><select value={draft.priority} onChange={(event) => setDraft({ ...draft, priority: event.target.value as Priority })}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option></select></label><label className="form-field"><span>Due date</span><input type="date" value={draft.due_date} onChange={(event) => setDraft({ ...draft, due_date: event.target.value })} /></label><label className="form-field"><span>Assignee</span><select value={draft.assignee_id} onChange={(event) => setDraft({ ...draft, assignee_id: event.target.value })}><option value="">Unassigned</option>{members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label><div className="form-field full"><span>Labels</span><div className="label-picker">{labels.length ? labels.map((label) => <button type="button" key={label.id} className={draft.label_ids.includes(label.id) ? 'label-choice chosen' : 'label-choice'} onClick={() => setDraft({ ...draft, label_ids: draft.label_ids.includes(label.id) ? draft.label_ids.filter((id) => id !== label.id) : [...draft.label_ids, label.id] })}><i style={{ background: label.color }} />{label.name}{draft.label_ids.includes(label.id) && <Check size={12} />}</button>) : <span className="muted-small">No labels yet. Create one from the Labels button.</span>}</div></div><div className="modal-footer"><button type="button" className="secondary-button" onClick={() => setModal(null)}>Cancel</button><button type="submit" className="primary-button" disabled={saving || !draft.title.trim()}>{saving ? <LoaderCircle size={16} className="spin" /> : <Check size={16} />}{saving ? 'Saving...' : editingId ? 'Save changes' : 'Create task'}</button></div></form></section></div>}

      {modal === 'details' && selectedTask && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setModal(null) }}><section className="modal-card detail-modal"><div className="modal-header"><div><div className="eyebrow">TASK OVERVIEW</div><h2>{selectedTask.title}</h2><p>Created {new Date(selectedTask.created_at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}</p></div><button className="icon-button" onClick={() => setModal(null)} aria-label="Close"><X size={19} /></button></div><div className="detail-meta"><span className={`priority-pill ${priorityMeta[selectedTask.priority].className}`}>{priorityMeta[selectedTask.priority].label} priority</span><span className="detail-date"><CalendarDays size={14} />{dateLabel(selectedTask.due_date)}</span><span className="detail-date">{columns.find((column) => column.id === selectedTask.status)?.title}</span></div><p className="detail-description">{selectedTask.description || 'No description has been added.'}</p><div className="detail-actions"><button className="secondary-button" onClick={() => openEditTask(selectedTask)}>Edit task</button><button className="danger-button" onClick={() => deleteTask(selectedTask)}><Trash2 size={15} />Delete</button></div><div className="detail-section"><h3><MessageCircle size={16} />Comments <span>{comments.length}</span></h3><div className="comment-list">{comments.length ? comments.map((comment) => <div className="comment-item" key={comment.id}><div className="comment-avatar">{initials(memberName)}</div><div><div className="comment-byline"><strong>{comment.user_id === userId ? memberName : 'Workspace member'}</strong><time>{new Date(comment.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</time></div><p>{comment.content}</p></div></div>) : <p className="muted-small">No comments yet. Start the conversation.</p>}</div><form className="comment-form" onSubmit={addComment}><input value={commentText} onChange={(event) => setCommentText(event.target.value)} placeholder="Write a comment..." /><button className="primary-button" disabled={!commentText.trim()}><Plus size={15} />Comment</button></form></div><div className="detail-section"><h3><Activity size={16} />Activity</h3><div className="activity-list">{activity.length ? activity.map((item) => <div className="activity-item" key={item.id}><span className="activity-dot" /><div><strong>{activityText(item)}</strong><time>{new Date(item.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</time></div></div>) : <p className="muted-small">No activity recorded yet.</p>}</div></div></section></div>}

      {modal === 'labels' && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setModal(null) }}><section className="modal-card label-modal"><div className="modal-header"><div><div className="eyebrow">ORGANIZATION</div><h2>Manage labels</h2><p>Create labels to categorize your tasks.</p></div><button className="icon-button" onClick={() => setModal(null)} aria-label="Close"><X size={19} /></button></div><form className="new-label-form" onSubmit={createLabel}><input value={newLabel} onChange={(event) => setNewLabel(event.target.value)} placeholder="Label name" maxLength={32} required /><input type="color" value={newLabelColor} onChange={(event) => setNewLabelColor(event.target.value)} aria-label="Label color" /><button className="primary-button" disabled={!newLabel.trim()}><Plus size={15} />Add label</button></form><div className="managed-labels">{labels.length ? labels.map((label) => <div className="managed-label" key={label.id}><i style={{ background: label.color }} /><span>{label.name}</span></div>) : <p className="muted-small">No labels created yet.</p>}</div></section></div>}
    </div>
  )
}

function DroppableColumn({ id, className, children }: { id: string; className: string; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id })
  return <section ref={setNodeRef} className={isOver ? `${className} column-over` : className}>{children}</section>
}

function SortableTaskCard({ task, member, onOpen }: { task: Task; member?: Member; onOpen: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task.id })
  const style = { transform: CSS.Transform.toString(transform), transition }
  return <div ref={setNodeRef} style={style} {...attributes} {...listeners} className={isDragging ? 'sortable-card dragging' : 'sortable-card'}><TaskCard task={task} member={member} onOpen={onOpen} /></div>
}

function TaskCard({ task, member, onOpen, overlay = false }: { task: Task; member?: Member; onOpen?: () => void; overlay?: boolean }) {
  const overdue = isOverdue(task.due_date, task.status)
  return <article className={overlay ? 'task-card overlay-card' : 'task-card'} onClick={onOpen} role={onOpen ? 'button' : undefined} tabIndex={onOpen ? 0 : undefined} onKeyDown={(event) => { if (onOpen && (event.key === 'Enter' || event.key === ' ')) onOpen() }}><div className="task-card-top"><div className="task-labels">{task.labels.slice(0, 2).map((label) => <span className="task-label" key={label.id}><i style={{ background: label.color }} />{label.name}</span>)}</div><span className={`priority-pill ${priorityMeta[task.priority].className}`}>{priorityMeta[task.priority].label}</span></div><h4>{task.title}</h4>{task.description && <p className="task-description">{task.description}</p>}<div className="task-card-bottom"><span className={overdue ? 'due-date overdue' : 'due-date'}><CalendarDays size={13} />{overdue ? 'Overdue · ' : ''}{dateLabel(task.due_date)}</span><div className="task-card-end">{task.comments_count > 0 && <span className="comment-count"><MessageCircle size={13} />{task.comments_count}</span>}{member && <span className="assignee-avatar" title={member.name} style={{ background: member.color }}>{initials(member.name)}</span>}</div></div></article>
}

function StatCard({ label, value, icon, tone = 'default' }: { label: string; value: number; icon: ReactNode; tone?: string }) {
  return <div className="stat-card"><div className={`stat-icon ${tone}`}>{icon}</div><span>{label}</span><strong>{value}</strong></div>
}

function ActivityView({ tasks, onOpen }: { tasks: Task[]; onOpen: (task: Task) => void }) {
  return <section className="content-panel"><div className="section-heading"><div><div className="eyebrow">WORKSPACE</div><h1>Recent activity</h1><p>Open a task to see its comments and activity history.</p></div></div><div className="activity-task-list">{tasks.length ? tasks.map((task) => <button key={task.id} className="activity-task-row" onClick={() => onOpen(task)}><span className="activity-task-icon"><Activity size={17} /></span><span className="activity-task-copy"><strong>{task.title}</strong><small>{columns.find((column) => column.id === task.status)?.title} · Updated {new Date(task.updated_at).toLocaleDateString()}</small></span><ChevronDown size={16} /></button>) : <p className="muted-small">No tasks to show.</p>}</div></section>
}

function activityText(item: ActivityItem) {
  if (item.action === 'task_created') return `Created “${String(item.details.title ?? 'a task')}”`
  if (item.action === 'task_updated') return 'Updated task details'
  if (item.action === 'status_changed') return `Moved task from ${String(item.details.from ?? 'another column')} to ${String(item.details.to ?? 'a new column')}`
  if (item.action === 'comment_added') return 'Added a comment'
  return item.action.replaceAll('_', ' ')
}

function SetupScreen() {
  return <div className="setup-screen"><div className="setup-card"><div className="brand-mark"><Command size={21} /></div><div className="eyebrow">ONE-TIME SETUP</div><h1>Connect your workspace</h1><p>TaskFlow needs your Supabase project URL and publishable key to securely create your guest account and load your tasks.</p><ol><li>Open your project in Supabase.</li><li>Go to Project Settings → API.</li><li>Copy the Project URL and publishable key.</li><li>Create a <code>.env</code> file in the project root using the example below.</li></ol><pre>VITE_SUPABASE_URL=https://your-project.supabase.co{ '\n' }VITE_SUPABASE_ANON_KEY=your-publishable-key</pre><p className="setup-note">Never put your service-role key in a frontend application.</p></div></div>
}

export default App