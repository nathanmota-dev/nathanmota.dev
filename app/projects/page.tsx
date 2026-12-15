"use client";
import { useTranslations } from "next-intl";


import { useState } from "react";
import { ExpandedProjectCard } from "@/components/cards/card-project-expanded/card-project-expanded";
import { CompactProjectCard } from "@/components/cards/card-project-compact/card-project-compact";
import { getResumeData } from "@/data/resume-data";
import { SegmentedControl } from "@/components/segmented-control/segmented-control";
import type { ProjectFilterType } from "@/types/segmented-control";
import type { ProjectType } from "@/types/project-card";

export default function Projects() {
    const t = useTranslations("projects");
    const resume = getResumeData(useTranslations("resume"));
    const [activeFilter, setActiveFilter] = useState<ProjectFilterType>("all");

    const featuredProjects = resume.projects.filter((project) => "featured" in project && project.featured);
    const otherProjects = resume.projects.filter((project) => !("featured" in project && project.featured));
    const filteredOthers = otherProjects.filter((project) => {
        if (activeFilter === "all") return true;
        return project.type === activeFilter;
    });

    return (
        <div className="max-w-3xl mx-auto py-2 px-4 sm:px-0">
            <div className="py-4 flex flex-col items-center text-center">
                <h2 className="text-4xl md:text-5xl font-bold tracking-tight leading-[1.1] pb-2">
                    {t("title")}
                </h2>
            </div>

            <main>
                <section className="grid grid-cols-1 md:grid-cols-2 gap-6 content-start px-4 lg:px-0 mt-4">
                    {featuredProjects.map((project) => (
                        <ExpandedProjectCard
                            key={project.title}
                            title={project.title}
                            description={project.description}
                            tags={project.techStack}
                            image={project.image.startsWith("/") ? project.image : `/${project.image}`}
                            githubLink={project.githubUrl}
                            deployLink={"deployUrl" in project ? project.deployUrl || undefined : undefined}
                            type={project.type as ProjectType}
                            href={"slug" in project ? `/projects/${project.slug}` : undefined}
                        />
                    ))}
                </section>

                <section className="mt-20 px-4 lg:px-0" aria-labelledby="other-projects">
                    <div className="flex flex-col items-center text-center">
                        <h3 id="other-projects" className="text-2xl md:text-3xl font-bold tracking-tight">
                            {t("others")}
                        </h3>
                        <p className="mt-2 text-sm text-muted-foreground">{t("othersDescription")}</p>

                        <SegmentedControl
                            activeFilter={activeFilter}
                            onFilterChange={setActiveFilter}
                        />
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 min-h-80 content-start">
                        {filteredOthers.length > 0 ? (
                            filteredOthers.map((project) => (
                                <CompactProjectCard
                                    key={project.title}
                                    title={project.title}
                                    description={project.description}
                                    tags={project.techStack}
                                    githubLink={project.githubUrl}
                                    deployLink={"deployUrl" in project ? project.deployUrl || undefined : undefined}
                                    type={project.type as ProjectType}
                                    image={project.image.startsWith("/") ? project.image : `/${project.image}`}
                                />
                            ))
                        ) : (
                            <div className="col-span-1 md:col-span-2 text-center py-12 text-muted-foreground">
                                {t("empty")}
                            </div>
                        )}
                    </div>
                </section>
            </main>
        </div>
    );
}
