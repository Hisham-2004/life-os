from django.contrib import admin

from . import models as m

for model in [m.Category, m.Tag, m.Project, m.Goal, m.Task, m.Habit, m.HabitLog, m.Subject, m.StudySession, m.Assignment,
              m.Exam, m.CalendarEvent, m.Note, m.JournalEntry, m.Notification, m.ActivityLog, m.Attachment]:
    admin.site.register(model)
