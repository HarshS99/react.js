from __future__ import annotations

import json
import math
import re
import uuid
from collections import Counter
from pathlib import Path

from .models import Citation, KnowledgeDoc, KnowledgeDocCreate


STOP_WORDS = {
    "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "how",
    "in", "is", "it", "of", "on", "or", "that", "the", "this", "to", "what",
    "when", "where", "which", "who", "why", "with", "we", "you", "your",
}


def tokenize(text: str) -> list[str]:
    tokens = re.findall(r"[a-z0-9_+#.-]+", text.lower())
    return [tok for tok in tokens if len(tok) > 1 and tok not in STOP_WORDS]


def extract_best_snippet(content: str, query_tokens: set[str], max_chars: int = 260) -> str:
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", content) if p.strip()]
    if not paragraphs:
        return content[:max_chars].strip()

    best_para = paragraphs[0]
    best_overlap = -1
    for para in paragraphs:
        if para.startswith("#") and len(paragraphs) > 1:
            continue
        para_tokens = set(tokenize(para))
        overlap = len(para_tokens & query_tokens)
        if overlap > best_overlap:
            best_overlap = overlap
            best_para = para

    cleaned = re.sub(r"\s+", " ", best_para).strip()
    if len(cleaned) <= max_chars:
        return cleaned
    return cleaned[: max_chars - 3].rstrip() + "..."


class KnowledgeBase:
    """Loads markdown knowledge docs and persists user-added documents with TF-IDF search."""

    def __init__(self, knowledge_dir: Path):
        self.knowledge_dir = Path(knowledge_dir)
        self.knowledge_dir.mkdir(parents=True, exist_ok=True)
        self.user_docs_file = self.knowledge_dir / "user_docs.json"
        self._docs: dict[str, KnowledgeDoc] = {}
        self.reload()

    def reload(self) -> None:
        self._docs.clear()

        for md_path in sorted(self.knowledge_dir.glob("*.md")):
            raw = md_path.read_text(encoding="utf-8")
            title = md_path.stem.replace("_", " ").title()
            first_line = raw.splitlines()[0].strip() if raw.splitlines() else ""
            if first_line.startswith("#"):
                title = first_line.lstrip("#").strip() or title
            doc_id = md_path.stem
            tags = [part for part in md_path.stem.split("_") if part]
            self._docs[doc_id] = KnowledgeDoc(
                id=doc_id,
                title=title,
                content=raw,
                tags=tags,
                source="builtin",
                word_count=len(raw.split()),
            )

        if self.user_docs_file.exists():
            try:
                items = json.loads(self.user_docs_file.read_text(encoding="utf-8"))
                for item in items:
                    doc = KnowledgeDoc(
                        id=item["id"],
                        title=item["title"],
                        content=item["content"],
                        tags=item.get("tags", []),
                        source="user",
                        word_count=len(item["content"].split()),
                    )
                    self._docs[doc.id] = doc
            except (json.JSONDecodeError, KeyError, TypeError):
                pass

    def _save_user_docs(self) -> None:
        user_items = [
            {
                "id": doc.id,
                "title": doc.title,
                "content": doc.content,
                "tags": doc.tags,
            }
            for doc in self._docs.values()
            if doc.source == "user"
        ]
        self.user_docs_file.write_text(
            json.dumps(user_items, indent=2), encoding="utf-8"
        )

    def list_docs(self) -> list[KnowledgeDoc]:
        return list(self._docs.values())

    def add_doc(self, payload: KnowledgeDocCreate) -> KnowledgeDoc:
        slug = re.sub(r"[^a-z0-9]+", "-", payload.title.lower()).strip("-")[:32] or "doc"
        doc_id = f"user-{slug}-{uuid.uuid4().hex[:6]}"
        clean_tags = [tag.strip().lower() for tag in payload.tags if tag.strip()]
        doc = KnowledgeDoc(
            id=doc_id,
            title=payload.title.strip(),
            content=payload.content.strip(),
            tags=clean_tags,
            source="user",
            word_count=len(payload.content.split()),
        )
        self._docs[doc_id] = doc
        self._save_user_docs()
        return doc

    def delete_doc(self, doc_id: str) -> bool:
        doc = self._docs.get(doc_id)
        if not doc or doc.source != "user":
            return False
        del self._docs[doc_id]
        self._save_user_docs()
        return True

    def search(self, query: str, top_k: int = 4) -> list[Citation]:
        query_tokens = tokenize(query)
        if not query_tokens or not self._docs:
            return []

        docs = list(self._docs.values())
        doc_token_counts: list[tuple[KnowledgeDoc, Counter[str], set[str]]] = []
        df: Counter[str] = Counter()

        for doc in docs:
            combined_text = f"{doc.title} {' '.join(doc.tags)} {doc.content}"
            tokens = tokenize(combined_text)
            counts = Counter(tokens)
            title_tags = set(tokenize(f"{doc.title} {' '.join(doc.tags)}"))
            doc_token_counts.append((doc, counts, title_tags))
            for tok in set(tokens):
                df[tok] += 1

        n_docs = len(docs)
        query_set = set(query_tokens)
        scored: list[Citation] = []

        for doc, counts, title_tags in doc_token_counts:
            total_terms = max(sum(counts.values()), 1)
            score = 0.0
            for q_tok in query_set:
                tf = counts.get(q_tok, 0)
                if tf > 0:
                    idf = math.log((n_docs + 1) / (df[q_tok] + 1)) + 1.0
                    tf_norm = (tf / total_terms) * 20.0
                    score += tf_norm * idf
                if q_tok in title_tags:
                    score += 0.45

            if score > 0.0:
                snippet = extract_best_snippet(doc.content, query_set)
                scored.append(
                    Citation(
                        doc_id=doc.id,
                        title=doc.title,
                        snippet=snippet,
                        score=round(score, 3),
                    )
                )

        scored.sort(key=lambda item: item.score, reverse=True)
        return scored[:top_k]
