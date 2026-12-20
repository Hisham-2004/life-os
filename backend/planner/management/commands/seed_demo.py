"""Create a demo account with realistic sample data (for trying LIFE OS out).

    python manage.py seed_demo                      # user "demo" / password "lifeos-demo-2026"
    python manage.py seed_demo --username me --password '...'
"""
import random
from datetime import datetime, time, timedelta

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.utils import timezone

from planner import models as m


class Command(BaseCommand):
    help = "Seed a demo user with sample data"

    def add_arguments(self, parser):
        parser.add_argument("--username", default="demo")
        parser.add_argument("--password", default="lifeos-demo-2026")
        parser.add_argument("--reset", action="store_true", help="Delete the user first if it exists")

    def handle(self, *args, **o):
        U = get_user_model()
        if o["reset"]:
            U.objects.filter(username=o["username"]).delete()
        if U.objects.filter(username=o["username"]).exists():
            self.stdout.write(self.style.WARNING("User exists — use --reset to recreate."))
            return
        u = U.objects.create_user(o["username"], f"{o['username']}@example.com", o["password"])
        u.profile.display_name = "Hisham" if o["username"] == "demo" else o["username"]
        u.profile.institution = "University of Asia Pacific"
        u.profile.save()
        rnd = random.Random(7)
        tz = timezone.get_current_timezone()
        today = timezone.localdate()

        def at(day_offset, h, mi=0):
            return timezone.make_aware(datetime.combine(today + timedelta(days=day_offset), time(h, mi)), tz)

        uni = m.Category.objects.create(user=u, name="University", kind="task", color="#22d3ee")
        personal = m.Category.objects.create(user=u, name="Personal", kind="task", color="#10b981")
        work = m.Category.objects.create(user=u, name="Freelance", kind="task", color="#8b5cf6")

        subs = [
            m.Subject.objects.create(user=u, name="Algorithms", code="CSE 221", instructor="Dr. Rahman", semester="Fall 2026", color="#22d3ee", weekly_target_minutes=360),
            m.Subject.objects.create(user=u, name="Database Systems", code="CSE 311", instructor="Ms. Akter", semester="Fall 2026", color="#8b5cf6", weekly_target_minutes=300),
            m.Subject.objects.create(user=u, name="Computer Networks", code="CSE 321", instructor="Dr. Hasan", semester="Fall 2026", color="#f59e0b", weekly_target_minutes=240),
            m.Subject.objects.create(user=u, name="Software Engineering", code="CSE 401", semester="Fall 2026", color="#10b981", weekly_target_minutes=180),
        ]
        goal = m.Goal.objects.create(user=u, title="Finish the semester with CGPA 3.85+", kind="academic", target_date=today + timedelta(days=45))
        for i, t in enumerate(["Midterms prepared", "All assignments on time", "Finals revision complete"]):
            m.GoalMilestone.objects.create(goal=goal, title=t, order=i, completed=i == 0)
        g2 = m.Goal.objects.create(user=u, title="Read 12 books this year", kind="personal", target_date=today.replace(month=12, day=31), manual_progress=58)
        m.Goal.objects.create(user=u, title="Land a summer internship", kind="professional", target_date=today + timedelta(days=150))

        proj = m.Project.objects.create(user=u, title="Portfolio website redesign", description="New design, projects section, blog and deploy to GitHub Pages.", color="#22d3ee", start_date=today - timedelta(days=10), deadline=today + timedelta(days=20))
        for i, (t, d, c) in enumerate([("Design system & wireframes", -3, True), ("Build pages", 8, False), ("Launch", 20, False)]):
            m.ProjectMilestone.objects.create(project=proj, title=t, due_date=today + timedelta(days=d), completed=c, order=i)
        proj2 = m.Project.objects.create(user=u, title="Dhaka City game prototype", description="Browser open-world prototype.", color="#f43f5e", status="active", deadline=today + timedelta(days=60))

        tasks = [
            ("Submit DB lab report", uni, "high", 1, 21, proj and None, "pending"), ("Algorithms problem set 5", uni, "high", 2, 23, None, "in_progress"),
            ("Networks quiz prep", uni, "medium", 3, 18, None, "pending"), ("Write portfolio About page", work, "medium", 4, 20, proj, "pending"),
            ("Projects section with filters", work, "high", 6, 20, proj, "pending"), ("Deploy preview to GitHub Pages", work, "low", 9, 20, proj, "pending"),
            ("Pay internet bill", personal, "medium", -1, 20, None, "pending"), ("Call Baba about weekend plans", personal, "low", 0, 19, None, "pending"),
            ("Player movement controller", work, "medium", 12, 20, proj2, "pending"), ("Reply to client email", work, "high", -2, 12, None, "pending"),
        ]
        for title, cat, pr, d, h, p, st in tasks:
            t = m.Task.objects.create(user=u, title=title, category=cat, priority=pr, deadline=at(d, h), project=p, status=st, estimated_minutes=rnd.choice([30, 45, 60, 90]),
                                      goal=goal if cat == uni else None)
            if title.startswith("Algorithms"):
                for i, s in enumerate(["Greedy problems", "DP problems", "Write-up"]):
                    m.SubTask.objects.create(task=t, title=s, order=i, completed=i == 0)
        # completed history over the past 3 weeks
        for i in range(28):
            day = rnd.randint(1, 21)
            dl = at(-day, rnd.randint(9, 21))
            t = m.Task.objects.create(user=u, title=rnd.choice(["Lecture notes review", "Lab exercise", "Client revisions", "Gym", "Groceries", "Read chapter", "Code review", "Practice problems"]),
                                      category=rnd.choice([uni, personal, work]), priority=rnd.choice(["high", "medium", "low"]), deadline=dl, status="completed",
                                      actual_minutes=rnd.choice([20, 30, 45, 60, 90]), project=proj if i % 5 == 0 else None)
            done = dl - timedelta(hours=rnd.choice([-3, 1, 2, 5]))
            m.Task.objects.filter(id=t.id).update(completed_at=done, created_at=done - timedelta(days=2))
        m.Task.objects.create(user=u, title="Daily review", category=personal, deadline=at(0, 22), reminder_at=at(0, 22), recurrence="daily", priority="medium")

        for i in range(1, 22):
            for s in rnd.sample(subs, rnd.randint(0, 2)):
                mins = rnd.choice([25, 25, 50, 50, 75, 90])
                end = at(-i, rnd.randint(10, 22))
                m.StudySession.objects.create(user=u, subject=s, status="completed", mode="pomodoro", planned_minutes=mins, actual_minutes=mins, started_at=end - timedelta(minutes=mins), ended_at=end, scheduled_start=end - timedelta(minutes=mins))
        m.StudySession.objects.create(user=u, subject=subs[0], title="DP practice", target="10 problems", scheduled_start=at(0, 20), planned_minutes=90)
        m.StudySession.objects.create(user=u, subject=subs[2], title="TCP/IP chapter", scheduled_start=at(1, 17), planned_minutes=60)

        m.Assignment.objects.create(user=u, subject=subs[1], title="ER diagram assignment", due_at=at(3, 23, 59), priority="high")
        m.Assignment.objects.create(user=u, subject=subs[3], title="SRS document", due_at=at(7, 23, 59), status="in_progress")
        ex = m.Exam.objects.create(user=u, subject=subs[0], title="Algorithms Midterm", exam_type="Midterm", date=at(6, 10), location="Room 704", syllabus="Greedy, Divide & Conquer, DP", preparation=45)
        for i, tp in enumerate(["Greedy proofs", "Master theorem", "Knapsack & LIS", "Past papers"]):
            m.RevisionPlanItem.objects.create(user=u, exam=ex, subject=subs[0], topic=tp, planned_date=today + timedelta(days=i), done=i == 0)
        m.Exam.objects.create(user=u, subject=subs[2], title="Networks Quiz 3", exam_type="Quiz", date=at(3, 11), preparation=30)

        m.CalendarEvent.objects.create(user=u, title="CSE 221 Lecture", kind="class", start=at(-((today.weekday() - 5) % 7), 9), end=at(-((today.weekday() - 5) % 7), 10, 30), location="Room 402", color="#22d3ee", recurrence="weekly")
        m.CalendarEvent.objects.create(user=u, title="CSE 311 Lab", kind="class", start=at(-((today.weekday() - 0) % 7), 14), end=at(-((today.weekday() - 0) % 7), 16), location="Lab 3", color="#8b5cf6", recurrence="weekly")
        m.CalendarEvent.objects.create(user=u, title="Team meeting — portfolio", start=at(0, 16), end=at(0, 17), color="#10b981", reminder_minutes=15)
        m.CalendarEvent.objects.create(user=u, title="Family dinner", start=at(2, 20), end=at(2, 22), color="#f59e0b", important=True)

        habits = [("Read 20 pages", "#22d3ee", "daily", []), ("Gym", "#f43f5e", "custom", [0, 2, 4]), ("Practice coding problems", "#8b5cf6", "daily", []), ("Fajr on time", "#10b981", "daily", [])]
        for name, color, freq, wd in habits:
            h = m.Habit.objects.create(user=u, name=name, color=color, frequency=freq, weekdays=wd, goal=g2 if name.startswith("Read") else None)
            m.Habit.objects.filter(id=h.id).update(created_at=timezone.now() - timedelta(days=60))
            for i in range(1, 60):
                day = today - timedelta(days=i)
                if h.is_due_on(day) and rnd.random() < (0.9 if i < 9 else 0.7):
                    m.HabitLog.objects.create(habit=h, date=day)

        m.Note.objects.create(user=u, title="DP patterns cheat sheet", subject=subs[0], content="<h2>Common DP patterns</h2><ul><li><strong>0/1 Knapsack</strong> — include/exclude</li><li><strong>LIS</strong> — O(n log n) with patience sorting</li><li><strong>Interval DP</strong> — matrix chain</li></ul><p>Practice: CSES DP section.</p>", favorite=True)
        n = m.Note.objects.create(user=u, title="Portfolio — content plan", project=proj, content="<p>Sections: Hero, Projects (Resource Loop, Iftar Mahfil site, Samadia), Skills, Contact.</p><ul data-type=\"taskList\"><li data-type=\"taskItem\" data-checked=\"true\">Pick colors</li><li data-type=\"taskItem\" data-checked=\"false\">Write case studies</li></ul>", pinned=True)
        t1, _ = m.Tag.objects.get_or_create(user=u, name="portfolio")
        n.tags.add(t1)
        for i in range(1, 12):
            m.JournalEntry.objects.create(user=u, date=today - timedelta(days=i), mood=rnd.choice([3, 4, 4, 5, 2, 4]), content=rnd.choice(["Productive day, finished the lab.", "Tired but studied DP for an hour.", "Good chat with friends after class.", "Struggled with focus in the afternoon."]))
        self.stdout.write(self.style.SUCCESS(f"Demo data created. Log in as {o['username']} / {o['password']}"))
