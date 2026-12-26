import csv
import io
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from django.urls import reverse
from django.utils import timezone

from .models import SerialRecord
from .views import PAGE_SIZE


class InventoryTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        users = get_user_model()
        cls.worker = users.objects.create_user(username="warehouse", password="Sample-Only-123")
        cls.other = users.objects.create_user(username="shift-b", password="Sample-Only-456")

    def record(self, serial, owner=None, *, age=None, worker_name=None):
        owner = owner or self.worker
        record = SerialRecord.objects.create(
            serial_number=serial,
            worker_name=worker_name if worker_name is not None else owner.username,
            uploader=owner,
        )
        if age:
            SerialRecord.objects.filter(pk=record.pk).update(processed_at=timezone.now() - age)
        return record

    def test_signed_out_visitors_cannot_access_inventory_or_export(self):
        for route in ("home", "legacy_home", "inventory_export"):
            response = self.client.get(reverse(route))
            self.assertRedirects(response, f"{reverse('login')}?next={reverse(route)}")

    def test_sign_in_and_post_only_sign_out(self):
        self.assertContains(self.client.get(reverse("login")), "Sign in")
        response = self.client.post(
            reverse("login"), {"username": self.worker.username, "password": "Sample-Only-123"}
        )
        self.assertRedirects(response, reverse("home"))
        self.assertEqual(self.client.get(reverse("logout")).status_code, 405)
        self.assertRedirects(self.client.post(reverse("logout")), reverse("login"))

    def test_serial_posts_use_signed_in_account_and_preserve_repeated_scans(self):
        self.client.force_login(self.worker)
        for _ in range(2):
            response = self.client.post(
                reverse("home"),
                {"serial_number": "  HDT-100  ", "uploader": self.other.pk, "worker_name": "fake"},
                follow=True,
            )
            self.assertContains(response, "Serial HDT-100 added to inventory.")
        self.assertEqual(
            list(SerialRecord.objects.values_list("serial_number", "worker_name", "uploader_id")),
            [("HDT-100", "warehouse", self.worker.pk)] * 2,
        )

    def test_invalid_serial_is_rejected(self):
        self.client.force_login(self.worker)
        for value in ("   ", "x" * 101, "a\0b"):
            with self.subTest(value=value):
                response = self.client.post(reverse("home"), {"serial_number": value})
                self.assertEqual(response.status_code, 400)
                self.assertTrue(response.context["form"].errors)
        self.assertEqual(SerialRecord.objects.count(), 0)

    def test_dashboard_filters_and_metrics_are_scoped_to_account(self):
        self.record("HDT-100")
        self.record("HDT-100", age=timedelta(days=3))
        self.record("LEGACY", age=timedelta(days=3))
        self.record("HDT-PRIVATE", self.other)
        self.client.force_login(self.worker)
        response = self.client.get(reverse("home"), {"q": "hdt", "period": "today"})
        self.assertContains(response, "HDT-100")
        self.assertNotContains(response, "HDT-PRIVATE")
        self.assertNotContains(response, "LEGACY")
        self.assertEqual(response.context["metrics"], {"total": 3, "unique": 2, "today": 1})
        self.assertEqual(response.context["page"].paginator.count, 1)
        self.assertIn("no-store", response.headers["Cache-Control"])

    def test_pagination_keeps_search_and_period(self):
        for number in range(PAGE_SIZE + 2):
            self.record(f"SERIAL-{number:03}")
        self.client.force_login(self.worker)
        first = self.client.get(reverse("home"), {"q": "SERIAL", "period": "today"})
        self.assertContains(first, "q=SERIAL&amp;period=today&amp;page=2")
        second = self.client.get(reverse("home"), {"q": "SERIAL", "period": "today", "page": 2})
        self.assertEqual(
            [record.serial_number for record in second.context["page"]],
            ["SERIAL-001", "SERIAL-000"],
        )

    def test_csv_obeys_search_scope_and_escapes_spreadsheet_formulas(self):
        self.record("=FLAG-7", worker_name="@warehouse")
        self.record("OLD-FLAG", age=timedelta(days=3))
        self.record("FLAG-OTHER", self.other)
        self.record("UNRELATED")
        self.client.force_login(self.worker)
        response = self.client.get(reverse("inventory_export"), {"q": "flag", "period": "today"})
        text = b"".join(response.streaming_content).decode("utf-8-sig")
        rows = list(csv.reader(io.StringIO(text)))
        self.assertEqual(rows[0], ["Serial number", "Logged by", "Recorded at"])
        self.assertEqual(rows[1][:2], ["'=FLAG-7", "'@warehouse"])
        self.assertEqual(len(rows), 2)
        self.assertIn("attachment", response.headers["Content-Disposition"])
        self.assertIn("no-store", response.headers["Cache-Control"])

    def test_record_text_is_escaped_and_post_requires_csrf(self):
        self.record("<sample>")
        client = Client(enforce_csrf_checks=True)
        client.force_login(self.worker)
        response = client.get(reverse("home"))
        self.assertContains(response, "&lt;sample&gt;")
        self.assertEqual(client.post(reverse("home"), {"serial_number": "NEW"}).status_code, 403)
