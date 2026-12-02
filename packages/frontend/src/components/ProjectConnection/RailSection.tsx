import { type FC, type ReactNode } from 'react';
import classes from './RailSection.module.css';

export const RailSection: FC<{ title: string; children: ReactNode }> = ({
    title,
    children,
}) => (
    <div className={classes.section}>
        <span className={classes.title}>{title}</span>
        {children}
    </div>
);
