import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import AdminHome from '../AdminHome';
import { useUnstaffedCourses } from '@/features/directory/hooks/useDirectory';

vi.mock('@/features/files/hooks/useRequests', () => ({
    useRequestStats: () => ({ data: { pending: 0 }, isLoading: false, error: null }),
}));
vi.mock('@/features/directory/hooks/useDirectory', () => ({ useUnstaffedCourses: vi.fn() }));
vi.mock('@/features/admin/hooks/useReports', () => ({ useOpenReportCount: () => ({ data: 0 }) }));

const course = (i: number) => ({ id: `c${i}`, code: `100${i}`, name: `Course ${i}`, major_id: 'm', year_id: 1, semester: 1 });

const renderHome = () => render(<MemoryRouter><AdminHome /></MemoryRouter>);

describe('AdminHome unstaffed-courses alert', () => {
    beforeEach(() => vi.mocked(useUnstaffedCourses).mockReset());

    it('flags courses without a lecturer and links to the courses page', () => {
        vi.mocked(useUnstaffedCourses).mockReturnValue({ data: [1, 2, 3, 4, 5, 6, 7].map(course) } as never);
        renderHome();
        expect(screen.getByRole('alert')).toHaveTextContent('7 courses need a lecturer');
        expect(screen.getByText('Course 1')).toBeInTheDocument();
        expect(screen.getByText('and 2 more…')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Assign lecturers' })).toHaveAttribute('href', '/admin/courses');
    });

    it('shows nothing when every course has a lecturer', () => {
        vi.mocked(useUnstaffedCourses).mockReturnValue({ data: [] } as never);
        renderHome();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
});
