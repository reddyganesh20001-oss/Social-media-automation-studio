
import React from 'react';
import { RankedArticle } from '../types';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';

interface ResultsChartProps {
    data: RankedArticle[];
}

const ResultsChart: React.FC<ResultsChartProps> = ({ data }) => {
    const chartData = data.map(article => ({
        name: `#${article.rank} ${article.source}`,
        'Growth Potential': article.analysis.growthPotential,
        'Reach Speed': article.analysis.reachSpeed,
    }));

    return (
        <div style={{ width: '100%', height: 300 }}>
            <ResponsiveContainer>
                <BarChart
                    data={chartData}
                    margin={{
                        top: 5,
                        right: 20,
                        left: -10,
                        bottom: 5,
                    }}
                >
                    <CartesianGrid strokeDasharray="3 3" stroke="#475569" />
                    <XAxis dataKey="name" tick={{ fill: '#94a3b8' }} fontSize={12} />
                    <YAxis tick={{ fill: '#94a3b8' }} domain={[0, 10]} />
                    <Tooltip 
                        contentStyle={{ 
                            backgroundColor: 'rgba(30, 41, 59, 0.9)', 
                            borderColor: '#475569',
                            color: '#e2e8f0'
                        }}
                        cursor={{fill: 'rgba(100, 116, 139, 0.2)'}}
                    />
                    <Legend wrapperStyle={{ color: '#e2e8f0' }}/>
                    <Bar dataKey="Growth Potential" fill="#a855f7" />
                    <Bar dataKey="Reach Speed" fill="#22d3ee" />
                </BarChart>
            </ResponsiveContainer>
        </div>
    );
};

export default ResultsChart;
