import nh3

ALLOWED_TAGS = {
    "p", "br", "strong", "b", "em", "i", "u", "s", "strike", "h1", "h2", "h3", "h4", "blockquote",
    "ul", "ol", "li", "code", "pre", "a", "hr", "span", "mark", "table", "thead", "tbody", "tr", "th", "td",
    "input", "label", "div",
}
ALLOWED_ATTRS = {
    "a": {"href", "title", "target"},
    "input": {"type", "checked", "disabled"},
    "li": {"data-type", "data-checked"},
    "ul": {"data-type"},
    "span": {"class"},
    "code": {"class"},
    "pre": {"class"},
    "label": set(),
    "div": set(),
}


def clean_html(value: str) -> str:
    if not value:
        return ""
    return nh3.clean(value, tags=ALLOWED_TAGS, attributes=ALLOWED_ATTRS, url_schemes={"http", "https", "mailto"}, link_rel="noopener noreferrer")
