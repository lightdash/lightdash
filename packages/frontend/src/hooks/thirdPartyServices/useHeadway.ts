import { useEffect, useState } from 'react';

const useHeadway = (enabled: boolean) => {
    const [isHeadwayLoaded, setIsHeadwayLoaded] = useState(false);

    useEffect(() => {
        if (!enabled || isHeadwayLoaded) return;

        const script = document.createElement('script');
        script.async = false;
        script.src = 'https://cdn.headwayapp.co/widget.js';
        document.head.appendChild(script);

        script.onload = () => {
            setIsHeadwayLoaded(true);
        };
    }, [enabled, isHeadwayLoaded]);

    return isHeadwayLoaded;
};

export default useHeadway;
