import * as React from 'react';
import { fetchDailyTasks, IDailyTask } from '../services/dailyTaskService';

export function useDailyTasks(): {
  tasks: IDailyTask[];
  loading: boolean;
  error: boolean;
  refresh: () => void;
} {
  const [tasks, setTasks] = React.useState<IDailyTask[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState(false);
  const [tick, setTick] = React.useState(0);
  const refresh = React.useCallback(() => setTick(t => t + 1), []);

  React.useEffect(() => {
    let active = true;
    fetchDailyTasks()
      .then(t => {
        if (!active) return;
        setTasks(t);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setError(true);
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tick]);

  return { tasks, loading, error, refresh };
}
