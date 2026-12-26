import csv
from datetime import datetime, time

from django.contrib import messages
from django.contrib.auth.decorators import login_required
from django.core.paginator import Paginator
from django.db.models import Count, Q
from django.http import StreamingHttpResponse
from django.shortcuts import redirect, render
from django.utils import timezone
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_GET, require_http_methods

from .forms import SerialRecordForm
from .models import SerialRecord

PAGE_SIZE = 12


def inventory_scope(request):
    day = timezone.localdate()
    start = timezone.make_aware(datetime.combine(day, time.min))
    owned = SerialRecord.objects.filter(uploader=request.user)
    query = request.GET.get("q", "").strip()[:100]
    period = "today" if request.GET.get("period") == "today" else "all"
    results = owned
    if query:
        results = results.filter(serial_number__icontains=query)
    if period == "today":
        results = results.filter(processed_at__gte=start)
    return owned, results, query, period, day, start


@login_required
@never_cache
@require_http_methods(["GET", "POST"])
def home(request):
    form = SerialRecordForm(request.POST if request.method == "POST" else None)
    if request.method == "POST" and form.is_valid():
        record = form.save(commit=False)
        record.uploader = request.user
        record.worker_name = request.user.get_username()[:150]
        record.save()
        messages.success(request, f"Serial {record.serial_number} added to inventory.")
        return redirect("home")

    owned, results, query, period, day, start = inventory_scope(request)
    metrics = owned.aggregate(
        total=Count("pk"),
        unique=Count("serial_number", distinct=True),
        today=Count("pk", filter=Q(processed_at__gte=start)),
    )
    page = Paginator(results, PAGE_SIZE).get_page(request.GET.get("page"))
    return render(
        request,
        "homepage/home.html",
        {
            "form": form,
            "metrics": metrics,
            "page": page,
            "query": query,
            "period": period,
            "workspace_day": day,
        },
        status=400 if request.method == "POST" else 200,
    )


class CsvBuffer:
    def write(self, value):
        return value


def csv_label(value):
    # Spreadsheet programs can interpret a serial or account name as a formula.
    if value[:1] in {"\t", "\r", "\n"} or value.lstrip().startswith(("=", "+", "-", "@")):
        return "'" + value
    return value


@login_required
@never_cache
@require_GET
def export_inventory(request):
    _, results, _, _, day, _ = inventory_scope(request)
    writer = csv.writer(CsvBuffer())

    def rows():
        yield "\ufeff" + writer.writerow(("Serial number", "Logged by", "Recorded at"))
        for item in results.iterator(chunk_size=1000):
            yield writer.writerow(
                (
                    csv_label(item.serial_number),
                    csv_label(item.worker_name),
                    timezone.localtime(item.processed_at).isoformat(timespec="seconds"),
                )
            )

    return StreamingHttpResponse(
        rows(),
        content_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="inventory-{day.isoformat()}.csv"'},
    )
