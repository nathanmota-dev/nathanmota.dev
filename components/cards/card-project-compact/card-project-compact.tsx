import { useTranslations } from "next-intl";
import Image from "next/image";
import { FiGithub, FiExternalLink } from "react-icons/fi";
import { Card, CardTitle, CardDescription } from "@/components/cards/card/card";
import { Badge } from "@/components/badge/badge";
import type { CompactProjectCardProps } from "@/types/project-card";

// Smaller sibling of ExpandedProjectCard for the "Other projects" grid.
// Rendered as a div, not <article>: globals.css styles article descendants for MDX posts.
export function CompactProjectCard({
    title,
    description,
    tags,
    githubLink,
    deployLink,
    type,
    image,
}: CompactProjectCardProps) {
    const t = useTranslations("projects");
    return (
        <Card className="group flex flex-col overflow-hidden p-0 border border-border/50 rounded-3xl transition-all duration-300 hover:shadow-xl hover:shadow-primary/5 hover:bg-black/2">
            <div className="relative w-full h-40 overflow-hidden">
                <Image
                    src={image}
                    alt={t("preview", { title })}
                    fill
                    sizes="(min-width: 768px) 384px, 100vw"
                    className="object-cover transition-transform duration-700 group-hover:scale-105 rounded-3xl"
                />
            </div>

            <div className="flex flex-col flex-1 p-5">
                <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        {t(type)}
                    </span>

                    <div className="flex gap-3">
                        {githubLink && (
                            <a
                                href={githubLink}
                                target="_blank"
                                rel="noreferrer"
                                className="text-muted-foreground hover:text-primary transition-colors"
                                title={t("github")}
                            >
                                <FiGithub className="w-4 h-4" />
                            </a>
                        )}
                        {deployLink && (
                            <a
                                href={deployLink}
                                target="_blank"
                                rel="noreferrer"
                                className="text-muted-foreground hover:text-primary transition-colors"
                                title={t("online")}
                            >
                                <FiExternalLink className="w-4 h-4" />
                            </a>
                        )}
                    </div>
                </div>

                <CardTitle className="text-lg font-bold">{title}</CardTitle>

                <CardDescription className="mt-1 font-sans text-sm line-clamp-2">
                    {description}
                </CardDescription>

                <div className="mt-auto pt-4 flex flex-wrap gap-1.5">
                    {tags.map((tag) => (
                        <Badge
                            key={tag}
                            variant="secondary"
                            className="px-2 py-0.5 rounded-lg text-[11px] bg-background/50"
                        >
                            {tag}
                        </Badge>
                    ))}
                </div>
            </div>
        </Card>
    );
}
