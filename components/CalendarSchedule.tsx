import React, { useState } from 'react';
import { ScheduleRule } from '../types';

interface CalendarScheduleProps {
  schedule: ScheduleRule[];
  setSchedule: React.Dispatch<React.SetStateAction<ScheduleRule[]>>;
  isAutoMode: boolean;
  setIsAutoMode: (val: boolean) => void;
}

const DAYS = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];

const CalendarSchedule: React.FC<CalendarScheduleProps> = ({ 
  schedule, 
  setSchedule, 
  isAutoMode, 
  setIsAutoMode 
}) => {
  const [newRuleDay, setNewRuleDay] = useState(1);
  const [newRuleStart, setNewRuleStart] = useState("09:00");
  const [newRuleEnd, setNewRuleEnd] = useState("18:00");

  const addRule = () => {
    const newRule: ScheduleRule = {
      id: crypto.randomUUID(),
      dayOfWeek: newRuleDay,
      startTime: newRuleStart,
      endTime: newRuleEnd,
      isActive: true
    };
    setSchedule([...schedule, newRule]);
  };

  const toggleRule = (id: string) => {
    setSchedule(schedule.map(r => r.id === id ? { ...r, isActive: !r.isActive } : r));
  };

  const deleteRule = (id: string) => {
    setSchedule(schedule.filter(r => r.id !== id));
  };

  return (
    <div className="bg-slate-800 rounded-xl border border-slate-700 p-6 shadow-xl">
      <div className="flex justify-between items-center mb-6">
        <div>
          <h2 className="text-xl font-bold text-white">Расписание охраны</h2>
          <p className="text-sm text-slate-400">Автоматический запуск ИИ в заданное время</p>
        </div>
        <div className="flex items-center gap-3">
            <span className={`text-sm font-semibold ${isAutoMode ? 'text-green-400' : 'text-slate-500'}`}>
                {isAutoMode ? 'АВТО-РЕЖИМ ВКЛ' : 'ВРУЧНУЮ'}
            </span>
            <button 
                onClick={() => setIsAutoMode(!isAutoMode)}
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${isAutoMode ? 'bg-green-600' : 'bg-slate-600'}`}
            >
                <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${isAutoMode ? 'translate-x-6' : 'translate-x-1'}`} />
            </button>
        </div>
      </div>

      {/* Add New Rule */}
      <div className="bg-slate-900/50 p-4 rounded-lg border border-slate-700 mb-6 flex flex-wrap gap-4 items-end">
        <div>
            <label className="block text-xs text-slate-400 mb-1">День недели</label>
            <select 
                value={newRuleDay} 
                onChange={(e) => setNewRuleDay(Number(e.target.value))}
                className="bg-slate-800 border border-slate-600 text-white text-sm rounded-lg focus:ring-blue-500 focus:border-blue-500 block w-full p-2.5"
            >
                {DAYS.map((day, idx) => (
                    <option key={idx} value={idx}>{day}</option>
                ))}
            </select>
        </div>
        <div>
            <label className="block text-xs text-slate-400 mb-1">Начало</label>
            <input 
                type="time" 
                value={newRuleStart}
                onChange={(e) => setNewRuleStart(e.target.value)}
                className="bg-slate-800 border border-slate-600 text-white text-sm rounded-lg focus:ring-blue-500 focus:border-blue-500 block w-full p-2.5"
            />
        </div>
        <div>
            <label className="block text-xs text-slate-400 mb-1">Конец</label>
            <input 
                type="time" 
                value={newRuleEnd}
                onChange={(e) => setNewRuleEnd(e.target.value)}
                className="bg-slate-800 border border-slate-600 text-white text-sm rounded-lg focus:ring-blue-500 focus:border-blue-500 block w-full p-2.5"
            />
        </div>
        <button 
            onClick={addRule}
            className="bg-blue-600 hover:bg-blue-500 text-white px-4 py-2.5 rounded-lg text-sm font-medium transition flex-grow md:flex-grow-0"
        >
            Добавить
        </button>
      </div>

      {/* List Rules */}
      <div className="space-y-3">
        {schedule.length === 0 ? (
            <div className="text-center text-slate-500 py-8">Расписание пусто. Камера работает только в ручном режиме.</div>
        ) : (
            schedule.map(rule => (
                <div key={rule.id} className="flex items-center justify-between bg-slate-700/30 p-4 rounded-lg border border-slate-700">
                    <div className="flex items-center gap-4">
                        <div className={`w-2 h-2 rounded-full ${rule.isActive ? 'bg-green-400' : 'bg-slate-500'}`}></div>
                        <div>
                            <p className="font-semibold text-white">{DAYS[rule.dayOfWeek]}</p>
                            <p className="text-sm text-slate-400">{rule.startTime} - {rule.endTime}</p>
                        </div>
                    </div>
                    <div className="flex gap-2">
                        <button 
                            onClick={() => toggleRule(rule.id)}
                            className="text-slate-400 hover:text-white p-2"
                            title={rule.isActive ? "Выключить правило" : "Включить правило"}
                        >
                            {rule.isActive ? (
                                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                                    <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8 7a1 1 0 00-1 1v4a1 1 0 001 1h4a1 1 0 001-1V8a1 1 0 00-1-1H8z" clipRule="evenodd" />
                                </svg>
                            ) : (
                                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                                    <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM9.555 7.168A1 1 0 008 8v4a1 1 0 001.555.832l3-2a1 1 0 000-1.664l-3-2z" clipRule="evenodd" />
                                </svg>
                            )}
                        </button>
                        <button 
                            onClick={() => deleteRule(rule.id)}
                            className="text-red-400 hover:text-red-300 p-2"
                            title="Удалить"
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                                <path fillRule="evenodd" d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z" clipRule="evenodd" />
                            </svg>
                        </button>
                    </div>
                </div>
            ))
        )}
      </div>
    </div>
  );
};

export default CalendarSchedule;
