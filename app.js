const $=s=>document.querySelector(s);
    const $$=s=>document.querySelectorAll(s);

    pdfjsLib.GlobalWorkerOptions.workerSrc='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

    const App={
        pdfDoc:null,
        currentPage:1,
        totalPages:0,
        zoom:1,
        zoomMode:'fit-width',
        rotation:0,
        fileName:'',
        fileId:'',
        fileData:null,
        annotations:[],
        bookmarks:[],
        notes:[],
        history:[],
        historyIndex:-1,
        editMode:false,
        currentTool:'highlight',
        editColor:'#FFEB3B',
        editSize:2,
        selectedAnnotation:null,
        deleteHighlightMode:false,
        currentSearch:'',
        searchResults:[],
        searchIndex:-1,
        viewMode:'single',
        continuousRenderedPages:1,
        touchStartDist:0,
        touchStartZoom:1,
        lastSavedPage:0,

        _resizeTimer:null,
        _zoomTimer:null,

        init(){
            this._zoomDisplay=$('#zoomValue');
            this.bindEvents();
            this.setupDragDrop();
            this.restoreLastSession();
        },

        async restoreLastSession(){
            try{
                const lastId=localStorage.getItem('lastOpenedFileId');
                if(!lastId)return;
                const docs=this.getRecentDocs();
                const doc=docs.find(d=>d.id===lastId);
                if(!doc)return;
                await this.openRecentDoc(doc.id,doc.name,true);
            }catch(e){console.log('Restore error',e);localStorage.removeItem('lastOpenedFileId');}
        },

        genId(str){let h=0;for(let i=0;i<str.length;i++){h=((h<<5)-h)+str.charCodeAt(i);h|=0;}return'h'+Math.abs(h).toString(36);},

        bindEvents(){
            const self=this;

            const fileInput=$('#fileInput');
            fileInput.addEventListener('change',e=>{
                if(e.target.files[0])self.loadPDF(e.target.files[0]);
                e.target.value='';
            });

            $('#btnBackToHome').addEventListener('click',()=>self.goHome());
            $('#btnPrevPage').addEventListener('click',()=>self.goToPage(self.currentPage-1));
            $('#btnNextPage').addEventListener('click',()=>self.goToPage(self.currentPage+1));
            $('#pageInput').addEventListener('change',e=>self.goToPage(parseInt(e.target.value)||1));

            $('#btnZoomIn').addEventListener('click',()=>self.stepZoom(1));
            $('#btnZoomOut').addEventListener('click',()=>self.stepZoom(-1));
            const zoomSelect=$('#zoomSelect');
            zoomSelect.replaceChildren(new Option('По ширине','fit-width'),new Option('По странице','fit-page'));
            for(let pct=25;pct<=500;pct+=5)zoomSelect.add(new Option(pct+'%',String(pct)));
            zoomSelect.value='100';
            $('#zoomSelect').addEventListener('change',e=>{
                const v=e.target.value;
                if(v==='fit-width'||v==='fit-page'){self.zoomMode=v;self.fitPage();}
                else self.setZoom(parseInt(v)/100);
            });

            $('#btnViewSingle').addEventListener('click',()=>self.setViewMode('single'));
            $('#btnViewDouble').addEventListener('click',()=>self.setViewMode('double'));
            $('#btnViewContinuous').addEventListener('click',()=>self.setViewMode('continuous'));

            $('#btnSidebar').addEventListener('click',()=>self.toggleSidebar());
            $('#btnSearch').addEventListener('click',()=>self.toggleSearch());
            $('#btnEditToggle').addEventListener('click',()=>self.toggleEditMode());
            $('#btnRotate').addEventListener('click',()=>self.rotatePage());
            $('#btnFullscreen').addEventListener('click',()=>self.toggleFullscreen());
            $('#btnMenu').addEventListener('click',e=>{e.stopPropagation();$('#dropdownMenu').classList.toggle('show');});
            document.addEventListener('click',()=>$('#dropdownMenu').classList.remove('show'));

            $('#btnPrint').addEventListener('click',()=>self.printPDF());
            $('#btnDownload').addEventListener('click',()=>self.downloadPDF());
            $('#btnSaveCopy').addEventListener('click',()=>self.saveCopy());
            $('#btnBookmarks').addEventListener('click',()=>self.addBookmark());
            $('#btnNotes').addEventListener('click',()=>self.addNote());
            $('#btnShowOutline').addEventListener('click',()=>self.toggleOutline());

            $('#btnSearchPrev').addEventListener('click',()=>self.searchPrev());
            $('#btnSearchNext').addEventListener('click',()=>self.searchNext());
            $('#btnSearchClose').addEventListener('click',()=>self.toggleSearch());
            $('#searchInput').addEventListener('input',e=>self.doSearch(e.target.value));
            $('#searchInput').addEventListener('keydown',e=>{if(e.key==='Enter'){e.shiftKey?self.searchPrev():self.searchNext();}});

            $$('.edit-tool-btn[data-tool]').forEach(btn=>{
                btn.addEventListener('click',()=>{
                    $$('.edit-tool-btn[data-tool]').forEach(b=>b.classList.remove('active'));
                    btn.classList.add('active');
                    self.currentTool=btn.dataset.tool;
                    self.deleteHighlightMode=false;
                    const deleteHighlightBtn=$('#btnDeleteHighlight');
                    if(deleteHighlightBtn)deleteHighlightBtn.classList.remove('active');
                    const annLayer=$('#annotationsLayer');
                    if(annLayer&&self.editMode)annLayer.style.cursor=self.currentTool==='text'?'text':'crosshair';
                });
            });
            $('#editColor').addEventListener('input',e=>self.editColor=e.target.value);
            $('#editSize').addEventListener('input',e=>self.editSize=parseInt(e.target.value));
            $('#btnUndo').addEventListener('click',()=>self.undo());
            $('#btnRedo').addEventListener('click',()=>self.redo());
            $('#btnDeleteAnnotation').addEventListener('click',()=>self.deleteSelected());

            const editToolbar=$('#editToolbar');
            if(editToolbar&&!$('#btnSaveAnnotations')){
                const saveBtn=document.createElement('button');
                saveBtn.className='edit-tool-btn';
                saveBtn.id='btnSaveAnnotations';
                saveBtn.title='Сохранить выделения на текущих местах';
                saveBtn.innerHTML='<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path><polyline points="17 21 17 13 7 13 7 21"></polyline><polyline points="7 3 7 8 15 8"></polyline></svg> Сохранить';
                editToolbar.appendChild(saveBtn);
                saveBtn.addEventListener('click',()=>self.lockAnnotationsToPage());

                const deleteHighlightBtn=document.createElement('button');
                deleteHighlightBtn.className='edit-tool-btn';
                deleteHighlightBtn.id='btnDeleteHighlight';
                deleteHighlightBtn.title='Удалять сохранённые выделения маркером';
                deleteHighlightBtn.innerHTML='<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"></path><path d="M8 6V4h8v2"></path><path d="M19 6l-1 14H6L5 6"></path></svg> Удалить маркер';
                editToolbar.appendChild(deleteHighlightBtn);

                deleteHighlightBtn.addEventListener('click',()=>{
                    self.deleteHighlightMode=!self.deleteHighlightMode;
                    deleteHighlightBtn.classList.toggle('active',self.deleteHighlightMode);
                    const annLayer=$('#annotationsLayer');
                    if(annLayer&&self.editMode){
                        annLayer.style.cursor=self.deleteHighlightMode?'not-allowed':(self.currentTool==='text'?'text':'crosshair');
                    }
                    self.showToast(self.deleteHighlightMode?'Нажмите на выделение маркером':'Удаление маркера выключено');
                });
            }

            $$('.sidebar-tab').forEach(tab=>{
                tab.addEventListener('click',()=>{
                    $$('.sidebar-tab').forEach(t=>t.classList.remove('active'));
                    tab.classList.add('active');
                    $$('.sidebar-panel').forEach(p=>p.classList.remove('active'));
                    const panelId='panel'+tab.dataset.tab.charAt(0).toUpperCase()+tab.dataset.tab.slice(1);
                    const panel=$('#'+panelId);
                    if(panel)panel.classList.add('active');
                });
            });

            $('#btnAddBookmark').addEventListener('click',()=>self.addBookmark());
            $('#btnAddNote').addEventListener('click',()=>self.addNote());

            $('#closeNoteModal').addEventListener('click',()=>$('#noteModal').style.display='none');
            $('#cancelNote').addEventListener('click',()=>$('#noteModal').style.display='none');
            $('#saveNote').addEventListener('click',()=>self.saveNote());
            $('#closeBookmarkModal').addEventListener('click',()=>$('#bookmarkModal').style.display='none');
            $('#cancelBookmark').addEventListener('click',()=>$('#bookmarkModal').style.display='none');
            $('#saveBookmark').addEventListener('click',()=>self.saveBookmark());
            $('#continueFromStart').addEventListener('click',()=>{$('#continueModal').style.display='none';});
            $('#continueFromLast').addEventListener('click',()=>{self.goToPage(self.lastSavedPage);$('#continueModal').style.display='none';});
            $('#closeTextModal').addEventListener('click',()=>$('#textModal').style.display='none');
            $('#cancelText').addEventListener('click',()=>$('#textModal').style.display='none');
            $('#saveText').addEventListener('click',()=>self.saveTextAnnotation());

            $('#barClose').addEventListener('click',()=>self.goHome());
            $('#barPrev').addEventListener('click',()=>self.goToPage(self.currentPage-1));
            $('#barNext').addEventListener('click',()=>self.goToPage(self.currentPage+1));
            $('#barPageInput').addEventListener('change',e=>self.goToPage(parseInt(e.target.value)||1));
            $('#barZoomIn').addEventListener('click',()=>self.stepZoom(1));
            $('#barZoomOut').addEventListener('click',()=>self.stepZoom(-1));

            $('#sidebarOverlay').addEventListener('click',()=>self.toggleSidebar());

            document.addEventListener('keydown',e=>{
                if(e.ctrlKey||e.metaKey){
                    if(e.key==='z'){e.preventDefault();self.undo();}
                    else if(e.key==='y'){e.preventDefault();self.redo();}
                    else if(e.key==='s'){e.preventDefault();self.saveCopy();}
                    else if(e.key==='f'){e.preventDefault();self.toggleSearch();}
                }
                if(e.key==='F11'){e.preventDefault();self.toggleFullscreen();}
                if(e.key==='ArrowLeft'&&!e.target.matches('input,textarea'))self.goToPage(self.currentPage-1);
                if(e.key==='ArrowRight'&&!e.target.matches('input,textarea'))self.goToPage(self.currentPage+1);
                if(e.key==='PageUp'&&!e.target.matches('input,textarea'))self.goToPage(self.currentPage-10);
                if(e.key==='PageDown'&&!e.target.matches('input,textarea'))self.goToPage(self.currentPage+10);
                if(e.key==='Home'&&!e.target.matches('input,textarea'))self.goToPage(1);
                if(e.key==='End'&&!e.target.matches('input,textarea'))self.goToPage(self.totalPages);
                if(!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.target.matches('input,textarea,select')){
                    if(e.key==='+'||e.key==='='){
                        e.preventDefault();
                        self.stepZoom(1);
                    }else if(e.key==='-'||e.key==='_'){
                        e.preventDefault();
                        self.stepZoom(-1);
                    }
                }
            });

            const viewer=$('#pdfViewer');
            viewer.addEventListener('wheel',e=>{
                if(e.ctrlKey||e.metaKey){
                    e.preventDefault();
                    clearTimeout(self._zoomTimer);
                    const newZoom=self.zoom*(e.deltaY<0?1.1:0.9);
                    self._zoomTimer=setTimeout(()=>self.setZoom(newZoom),50);
                }
            },{passive:false});

            this.setupTouchEvents(viewer);
            this.setupMousePanAndSideNavigation(viewer);

            const annotationsLayer=$('#annotationsLayer');
            let annDrawing=false;
            let annStartX=0,annStartY=0;
            let annPoints=[];
            let annPreview=null;

            const annPos=e=>{
                const r=$('#pdfCanvasContainer').getBoundingClientRect();
                return {x:e.clientX-r.left,y:e.clientY-r.top};
            };

            const clearAnnPreview=()=>{
                if(annPreview){annPreview.remove();annPreview=null;}
            };

            annotationsLayer.addEventListener('pointerdown',e=>{
                if(!self.editMode||e.button!==0)return;

                const existing=e.target.closest('.annotation');
                if(existing){
                    e.stopPropagation();

                    if(self.deleteHighlightMode){
                        const ann=self.annotations.find(a=>a.id===existing.dataset.id);
                        if(ann&&ann.type==='highlight'){
                            self.history=self.history.slice(0,self.historyIndex+1);
                            self.history.push({action:'delete',data:ann});
                            self.historyIndex++;
                            self.annotations=self.annotations.filter(a=>a.id!==ann.id);
                            self.selectedAnnotation=null;
                            self.saveAnnotations();
                            self.renderAnnotations();
                            self.showToast('Выделение маркером удалено');
                        }else{
                            self.showToast('Это не выделение маркером');
                        }
                        return;
                    }

                    $$('.annotation.selected').forEach(a=>a.classList.remove('selected'));
                    existing.classList.add('selected');
                    self.selectedAnnotation=existing.dataset.id;
                    return;
                }

                $$('.annotation.selected').forEach(a=>a.classList.remove('selected'));
                self.selectedAnnotation=null;

                if(self.deleteHighlightMode)return;

                const p=annPos(e);

                if(self.currentTool==='text'){
                    $('#textModal').style.display='flex';
                    $('#addTextInput').value='';
                    delete $('#textModal').dataset.editId;
                    $('#textModal').dataset.x=p.x;
                    $('#textModal').dataset.y=p.y;
                    return;
                }

                if(!['highlight','underline','strikethrough','line','rect','draw'].includes(self.currentTool))return;

                e.preventDefault();
                e.stopPropagation();
                annDrawing=true;
                annStartX=p.x;
                annStartY=p.y;
                annPoints=[p];
                try{annotationsLayer.setPointerCapture(e.pointerId);}catch(err){}

                if(self.currentTool==='draw'){
                    annPreview=document.createElementNS('http://www.w3.org/2000/svg','svg');
                    annPreview.setAttribute('viewBox',`0 0 ${annotationsLayer.clientWidth} ${annotationsLayer.clientHeight}`);
                    Object.assign(annPreview.style,{position:'absolute',inset:'0',width:'100%',height:'100%',pointerEvents:'none'});
                    const poly=document.createElementNS('http://www.w3.org/2000/svg','polyline');
                    poly.setAttribute('fill','none');
                    poly.setAttribute('stroke',self.editColor);
                    poly.setAttribute('stroke-width',self.editSize);
                    poly.setAttribute('stroke-linecap','round');
                    poly.setAttribute('stroke-linejoin','round');
                    annPreview.appendChild(poly);
                    annotationsLayer.appendChild(annPreview);
                }else{
                    annPreview=document.createElement('div');
                    Object.assign(annPreview.style,{
                        position:'absolute',
                        left:p.x+'px',
                        top:p.y+'px',
                        width:'0px',
                        height:'0px',
                        pointerEvents:'none',
                        zIndex:'20'
                    });
                    if(self.currentTool==='highlight'){
                        annPreview.style.background=self.editColor+'55';
                    }else if(self.currentTool==='underline'){
                        annPreview.style.borderBottom='2px solid '+self.editColor;
                    }else if(self.currentTool==='strikethrough'){
                        annPreview.style.borderTop='2px solid '+self.editColor;
                    }else if(self.currentTool==='rect'){
                        annPreview.style.border=Math.max(1,self.editSize)+'px solid '+self.editColor;
                    }else if(self.currentTool==='line'){
                        annPreview.style.height=Math.max(1,self.editSize)+'px';
                        annPreview.style.background=self.editColor;
                        annPreview.style.transformOrigin='0 50%';
                    }
                    annotationsLayer.appendChild(annPreview);
                }
            });

            annotationsLayer.addEventListener('pointermove',e=>{
                if(!annDrawing)return;
                const p=annPos(e);

                if(self.currentTool==='draw'){
                    annPoints.push(p);
                    const poly=annPreview&&annPreview.querySelector('polyline');
                    if(poly)poly.setAttribute('points',annPoints.map(pt=>pt.x+','+pt.y).join(' '));
                    return;
                }

                const dx=p.x-annStartX;
                const dy=p.y-annStartY;

                if(self.currentTool==='line'){
                    const len=Math.hypot(dx,dy);
                    const angle=Math.atan2(dy,dx)*180/Math.PI;
                    annPreview.style.left=annStartX+'px';
                    annPreview.style.top=annStartY+'px';
                    annPreview.style.width=len+'px';
                    annPreview.style.transform='rotate('+angle+'deg)';
                }else{
                    const left=Math.min(annStartX,p.x);
                    const top=Math.min(annStartY,p.y);
                    const w=Math.abs(dx);
                    const h=Math.abs(dy);
                    annPreview.style.left=left+'px';
                    annPreview.style.top=top+'px';
                    annPreview.style.width=w+'px';
                    annPreview.style.height=h+'px';

                    if(self.currentTool==='strikethrough'){
                        annPreview.style.borderTop='none';
                        annPreview.style.height='0';
                        annPreview.style.top=(top+h/2)+'px';
                        annPreview.style.borderBottom='2px solid '+self.editColor;
                    }
                }
            });

            const finishAnnotation=e=>{
                if(!annDrawing)return;
                annDrawing=false;
                try{annotationsLayer.releasePointerCapture(e.pointerId);}catch(err){}

                const p=annPos(e);
                const dx=p.x-annStartX;
                const dy=p.y-annStartY;
                const id='ann_'+Date.now();
                let ann=null;

                if(self.currentTool==='draw'){
                    if(annPoints.length>1){
                        ann={id,type:'draw',page:self.currentPage,points:annPoints,color:self.editColor,size:self.editSize,zoom:self.zoom};
                    }
                }else if(self.currentTool==='line'){
                    const len=Math.hypot(dx,dy);
                    if(len>3){
                        ann={id,type:'line',page:self.currentPage,x:annStartX,y:annStartY,w:len,h:self.editSize,color:self.editColor,size:self.editSize,angle:Math.atan2(dy,dx)*180/Math.PI,zoom:self.zoom};
                    }
                }else{
                    const x=Math.min(annStartX,p.x);
                    const y=Math.min(annStartY,p.y);
                    const w=Math.abs(dx);
                    const h=Math.abs(dy);

                    if(w>3||h>3){
                        ann={id,type:self.currentTool,page:self.currentPage,x,y,w:Math.max(w,4),h:Math.max(h,4),color:self.editColor,size:self.editSize,zoom:self.zoom};
                    }
                }

                clearAnnPreview();
                if(ann)self.pushAnnotation(ann);
                self.renderAnnotations();
            };

            annotationsLayer.addEventListener('pointerup',finishAnnotation);
            annotationsLayer.addEventListener('pointercancel',e=>{
                annDrawing=false;
                clearAnnPreview();
            });

            window.addEventListener('resize',()=>{if(self.pdfDoc){clearTimeout(self._resizeTimer);self._resizeTimer=setTimeout(()=>{if(self.viewMode==='continuous')self.renderContinuous();else if(self.viewMode==='double')self.renderDouble();else self.renderPage(self.currentPage);},150);}});
        },

        setupTouchEvents(el){
            const self=this;
            let startX,startY,swiping=false;
            let pinchZooming=false;
            let pinchScale=1;
            let horizontalPan=false;
            const container=$('#pdfCanvasContainer');

            el.addEventListener('touchstart',e=>{
                if(e.touches.length===2){
                    pinchZooming=true;
                    swiping=false;
                    const dx=e.touches[0].clientX-e.touches[1].clientX;
                    const dy=e.touches[0].clientY-e.touches[1].clientY;
                    self.touchStartDist=Math.sqrt(dx*dx+dy*dy);
                    self.touchStartZoom=self.zoom;
                    pinchScale=1;
                    container.style.transition='none';
                }else if(e.touches.length===1){
                    startX=e.touches[0].clientX;
                    startY=e.touches[0].clientY;
                    horizontalPan=el.scrollWidth>el.clientWidth+2;
                    swiping=!horizontalPan&&!self.editMode;
                }
            },{passive:true});

            el.addEventListener('touchmove',e=>{
                if(e.touches.length===2&&pinchZooming){
                    e.preventDefault();
                    const dx=e.touches[0].clientX-e.touches[1].clientX;
                    const dy=e.touches[0].clientY-e.touches[1].clientY;
                    const dist=Math.sqrt(dx*dx+dy*dy);
                    pinchScale=dist/self.touchStartDist;
                    const previewZoom=self.touchStartZoom*pinchScale;
                    container.style.transform='scale('+pinchScale+')';
                    container.style.transformOrigin='center center';
                    self._zoomDisplay.textContent=Math.round(previewZoom*100)+'%';
                    document.getElementById('barZoomValue').textContent=Math.round(previewZoom*100)+'%';
                }
            },{passive:false});

            el.addEventListener('touchend',e=>{
                if(pinchZooming&&e.touches.length<2){
                    pinchZooming=false;
                    container.style.transition='';
                    container.style.transform='';
                    const finalZoom=Math.max(0.25,Math.min(5,self.touchStartZoom*pinchScale));
                    self.setZoom(finalZoom);
                }
                if(swiping&&!horizontalPan&&el.scrollWidth<=el.clientWidth+2&&e.changedTouches.length===1&&(e.touches.length===0)){
                    const dx=e.changedTouches[0].clientX-startX;
                    const dy=e.changedTouches[0].clientY-startY;
                    if(Math.abs(dx)>80&&Math.abs(dy)<60){
                        if(dx<0)self.goToPage(self.currentPage+1);
                        else self.goToPage(self.currentPage-1);
                    }
                }
                swiping=false;
            });
        },

        setupMousePanAndSideNavigation(viewer){
            const self=this;
            let pointerDown=false;
            let dragging=false;
            let startX=0,startY=0,startScrollLeft=0,startScrollTop=0;
            let suppressClick=false;
            const dragThreshold=4;

            const isInteractiveTarget=target=>{
                return !!target.closest('button,input,textarea,select,a,.pdf-link-hotspot,.annotation,.edit-toolbar,.toolbar,.bottom-bar,.sidebar,.search-bar,.modal');
            };

            viewer.addEventListener('pointerdown',e=>{
                if(e.pointerType!=='mouse'||e.button!==0)return;
                if(self.editMode||isInteractiveTarget(e.target))return;

                pointerDown=true;
                dragging=false;
                suppressClick=false;
                startX=e.clientX;
                startY=e.clientY;
                startScrollLeft=viewer.scrollLeft;
                startScrollTop=viewer.scrollTop;
            });

            viewer.addEventListener('pointermove',e=>{
                if(!pointerDown)return;

                const dx=e.clientX-startX;
                const dy=e.clientY-startY;

                if(!dragging&&Math.hypot(dx,dy)>=dragThreshold){
                    dragging=true;
                    suppressClick=true;
                    viewer.classList.add('mouse-panning');
                    try{viewer.setPointerCapture(e.pointerId);}catch(err){}
                }

                if(!dragging)return;

                e.preventDefault();
                viewer.scrollLeft=startScrollLeft-dx;
                viewer.scrollTop=startScrollTop-dy;
            });

            const finishDrag=e=>{
                if(!pointerDown)return;
                pointerDown=false;

                if(dragging){
                    dragging=false;
                    viewer.classList.remove('mouse-panning');
                    try{viewer.releasePointerCapture(e.pointerId);}catch(err){}
                    setTimeout(()=>{suppressClick=false;},0);
                }
            };

            viewer.addEventListener('pointerup',finishDrag);
            viewer.addEventListener('pointercancel',finishDrag);
            viewer.addEventListener('mouseleave',e=>{
                if(pointerDown&&!dragging){
                    pointerDown=false;
                }
            });

            viewer.addEventListener('click',e=>{
                if(suppressClick){
                    e.preventDefault();
                    e.stopPropagation();
                    return;
                }
                if(self.editMode||self.viewMode==='continuous'||isInteractiveTarget(e.target))return;

                if(self.viewMode==='double'){
                    const rect=viewer.getBoundingClientRect();
                    const relativeX=(e.clientX-rect.left)/rect.width;
                    if(relativeX<0.3)self.goToPage(self.currentPage-1);
                    else if(relativeX>0.7)self.goToPage(self.currentPage+1);
                    return;
                }

                const pageContainer=$('#pdfCanvasContainer');
                if(!pageContainer)return;
                const pageRect=pageContainer.getBoundingClientRect();
                const x=e.clientX;
                const y=e.clientY;
                const insidePage=x>=pageRect.left&&x<=pageRect.right&&y>=pageRect.top&&y<=pageRect.bottom;
                if(insidePage)return;
                if(x<pageRect.left)self.goToPage(self.currentPage-1);
                else if(x>pageRect.right)self.goToPage(self.currentPage+1);
            });

            viewer.style.cursor='grab';

            if(!document.getElementById('mousePanStyles')){
                const style=document.createElement('style');
                style.id='mousePanStyles';
                style.textContent=`
                    #pdfViewer {
                        min-width: 0;
                        min-height: 0;
                        overflow: auto;
                        justify-content: flex-start;
                    }
                    #pdfCanvasContainer {
                        position: relative;
                        flex: none;
                        max-width: none;
                    }
                    #pdfViewer:has(> #pdfCanvasContainer.wide-pan)::before,
                    #pdfViewer:has(> #pdfCanvasContainer.wide-pan)::after {
                        content: '';
                        display: block;
                        flex: 0 0 75%;
                        height: 1px;
                        pointer-events: none;
                    }
                    #pdfViewer > #pdfCanvasContainer.wide-pan {
                        margin-left: 0;
                        margin-right: 0;
                    }
                    #pdfCanvas { max-width: none; max-height: none; }
                    #annotationsLayer {
                        z-index: 5;
                    }
                    #pdfLinkLayer {
                        z-index: 30;
                    }
                    .pdf-link-layer .pdf-link-hotspot {
                        pointer-events: auto;
                    }
                    #annotationsLayer .annotation.selected {
                        outline: 2px solid #007AFF;
                        outline-offset: 2px;
                    }
                    #annotationsLayer .annotation-draw.selected {
                        filter: drop-shadow(0 0 2px #007AFF);
                    }
                    #pdfViewer.mouse-panning,
                    #pdfViewer.mouse-panning * {
                        cursor: grabbing !important;
                        user-select: none !important;
                    }
                `;
                document.head.appendChild(style);
            }
        },

        setupDragDrop(){
            const self=this;
            const area=$('#uploadArea');
            ['dragenter','dragover','dragleave','drop'].forEach(ev=>{
                area.addEventListener(ev,e=>{e.preventDefault();e.stopPropagation();});
            });
            ['dragenter','dragover'].forEach(ev=>{
                area.addEventListener(ev,()=>area.classList.add('dragover'));
            });
            ['dragleave','drop'].forEach(ev=>{
                area.addEventListener(ev,()=>area.classList.remove('dragover'));
            });
            area.addEventListener('drop',e=>{
                const f=e.dataTransfer.files[0];
                if(f&&f.type==='application/pdf')self.loadPDF(f);
            });
        },

        async loadPDF(file){
            this.fileName=file.name;
            this.fileId=this.genId(file.name+file.size+file.lastModified);

            this.showUI();
            document.getElementById('docTitle').textContent=this.fileName;
            document.getElementById('totalPages').textContent='...';
            document.getElementById('barTotalPages').textContent='...';

            try{
                const buf=await file.arrayBuffer();
                this.fileData=new Uint8Array(buf);
                const fileCopy=new Uint8Array(this.fileData);
                await this.saveFileToDB(this.fileId,fileCopy);
                localStorage.setItem('lastOpenedFileId',this.fileId);
                this.pdfDoc=await pdfjsLib.getDocument({data:this.fileData}).promise;
                this._pageCache={};
            }catch(e){
                alert('Ошибка загрузки PDF: '+e.message);
                this.goHome();
                return;
            }

            this.totalPages=this.pdfDoc.numPages;
            this.currentPage=1;
            this.rotation=0;
            this.annotations=[];
            this.bookmarks=[];
            this.notes=[];
            this.history=[];
            this.historyIndex=-1;

            document.getElementById('totalPages').textContent=this.totalPages;
            document.getElementById('barTotalPages').textContent=this.totalPages;
            this.updateZoomDisplay();

            const saved=this.getSavedData();
            const startPage=(saved&&saved.currentPage>1)?saved.currentPage:1;
            this.goToPage(startPage);

            this.loadData();
            this.loadOutline();
            this.generateThumbnails();
            this.updateRecentDocs();

            if(saved&&saved.currentPage>1&&startPage===saved.currentPage){
                this.lastSavedPage=saved.currentPage;
                document.getElementById('continuePageNum').textContent=saved.currentPage;
                document.getElementById('continueModal').style.display='flex';
            }
        },

        showUI(){
            document.getElementById('homeScreen').style.display='none';
            document.getElementById('readerScreen').style.display='flex';
            document.getElementById('bottomBar').style.display='flex';
            document.getElementById('toolbar').style.display='flex';
        },

        goHome(){
            document.getElementById('homeScreen').style.display='flex';
            document.getElementById('readerScreen').style.display='none';
            document.getElementById('bottomBar').style.display='none';
            if(this._singlePageContainer)this._singlePageContainer.classList.remove('wide-pan');
            const panContainer=$('#pdfCanvasContainer');
            if(panContainer)panContainer.classList.remove('wide-pan');
            this.pdfDoc=null;
            this.editMode=false;
            document.getElementById('editToolbar').style.display='none';
            document.getElementById('searchBar').style.display='none';
            this.updateRecentDocs();
            localStorage.removeItem('lastOpenedFileId');
        },

        toggleSidebar(){
            const sb=$('#sidebar');
            const isMobile=window.innerWidth<=768;
            if(isMobile){
                sb.classList.toggle('open');
            }else{
                sb.style.display=sb.style.display==='none'?'flex':'none';
            }
        },

        toggleSearch(){
            const sb=$('#searchBar');
            sb.style.display=sb.style.display==='none'?'block':'none';
            if(sb.style.display==='block')$('#searchInput').focus();
        },

        toggleOutline(){
            const tab=$$('.sidebar-tab').forEach(t=>t.classList.remove('active'));
            $$('.sidebar-panel').forEach(p=>p.classList.remove('active'));
            $$('.sidebar-tab')[3].classList.add('active');
            const panel=$('#panelOutline');
            if(panel)panel.classList.add('active');
            if($('#sidebar').style.display==='none')this.toggleSidebar();
        },

        toggleEditMode(){
            this.editMode=!this.editMode;
            const tb=$('#editToolbar');
            const btn=$('#btnEditToggle');
            const annLayer=$('#annotationsLayer');
            const linkLayer=$('#pdfLinkLayer');

            if(this.editMode){
                tb.style.display='flex';
                btn.classList.add('active');
                if(annLayer){
                    annLayer.style.pointerEvents='auto';
                    annLayer.style.zIndex='40';
                    annLayer.style.cursor=this.currentTool==='text'?'text':'crosshair';
                }
                if(linkLayer){
                    linkLayer.style.pointerEvents='none';
                    linkLayer.style.zIndex='1';
                    linkLayer.querySelectorAll('a').forEach(a=>a.style.pointerEvents='none');
                }
            }else{
                tb.style.display='none';
                btn.classList.remove('active');
                if(annLayer){
                    annLayer.style.pointerEvents='none';
                    annLayer.style.zIndex='5';
                    annLayer.style.cursor='';
                }
                if(linkLayer){
                    linkLayer.style.pointerEvents='none';
                    linkLayer.style.zIndex='30';
                    linkLayer.querySelectorAll('a').forEach(a=>a.style.pointerEvents='auto');
                }
                this.deleteHighlightMode=false;
                const deleteHighlightBtn=$('#btnDeleteHighlight');
                if(deleteHighlightBtn)deleteHighlightBtn.classList.remove('active');
                $$('.annotation.selected').forEach(a=>a.classList.remove('selected'));
                this.selectedAnnotation=null;
            }
        },

        toggleFullscreen(){
            if(!document.fullscreenElement){
                document.documentElement.requestFullscreen().catch(()=>{});
            }else{
                document.exitFullscreen();
            }
        },

        updateWidePan(container){
            const viewer=$('#pdfViewer');
            const enabled=this.viewMode==='single'&&this.zoom>1;
            const wasEnabled=container.classList.contains('wide-pan');
            container.classList.toggle('wide-pan',enabled);
            if(enabled&&!wasEnabled){
                viewer.scrollLeft=Math.max(0,(viewer.scrollWidth-viewer.clientWidth)/2);
            }else if(!enabled&&wasEnabled){
                viewer.scrollLeft=0;
            }
        },

        async renderPage(num){
            if(!this.pdfDoc)return;
            if(this._renderTask){try{this._renderTask.cancel();}catch(e){}this._renderTask=null;}
            if(!this._pageCache)this._pageCache={};
            const renderToken=this._singleRenderToken=(this._singleRenderToken||0)+1;
            const oldLinks=$('#pdfLinkLayer');if(oldLinks){oldLinks.replaceChildren();oldLinks.parentElement._linkToken=(oldLinks.parentElement._linkToken||0)+1;}
            const zoom=this.zoom, rotation=this.rotation;
            const density=Math.max(2,window.devicePixelRatio||1);
            const key=num+'_'+this.zoom+'_'+this.rotation+'_'+density;
            if(this._pageCache[key]){
                const cached=this._pageCache[key];
                const canvas=$('#pdfCanvas');
                canvas.width=cached.width;
                canvas.height=cached.height;
                canvas.getContext('2d').drawImage(cached,0,0);
                const container=$('#pdfCanvasContainer');
                canvas.style.width=container.style.width=cached.cssWidth+'px';
                canvas.style.height=container.style.height=cached.cssHeight+'px';
                this.updateWidePan(container);
                canvas.style.imageRendering='auto';
                this.renderAnnotations();
                await this.renderPdfLinks(num);
                return;
            }
            try{
                const page=await this.pdfDoc.getPage(num);
                if(renderToken!==this._singleRenderToken||this.viewMode!=='single')return;
                const vp=page.getViewport({scale:zoom,rotation});
                const canvas=$('#pdfCanvas');
                const ctx=canvas.getContext('2d');
                const offscreen=document.createElement('canvas');
                const ratio=Math.min(density,Math.sqrt(16000000/(vp.width*vp.height)),8192/vp.width,8192/vp.height);
                offscreen.width=Math.ceil(vp.width*ratio);
                offscreen.height=Math.ceil(vp.height*ratio);
                offscreen.cssWidth=vp.width;
                offscreen.cssHeight=vp.height;
                const offCtx=offscreen.getContext('2d');
                this._renderTask=page.render({canvasContext:offCtx,viewport:vp,transform:[ratio,0,0,ratio,0,0]});
                await this._renderTask.promise;
                if(renderToken!==this._singleRenderToken||this.viewMode!=='single')return;
                this._renderTask=null;
                canvas.width=offscreen.width;
                canvas.height=offscreen.height;
                canvas.style.width=vp.width+'px';
                canvas.style.height=vp.height+'px';
                canvas.style.imageRendering='auto';
                ctx.drawImage(offscreen,0,0);

                const container=$('#pdfCanvasContainer');
                container.style.width=vp.width+'px';
                container.style.height=vp.height+'px';
                this.updateWidePan(container);

                this._pageCache[key]=offscreen;

                const cacheKeys=Object.keys(this._pageCache);
                if(cacheKeys.length>4){
                    delete this._pageCache[cacheKeys[0]];
                }

                this.renderAnnotations();
                await this.renderPdfLinks(num);
            }catch(e){if(e.message&&(e.message.includes('cancel')||e.message.includes('Todo')))return;console.error('Render error',e);}
        },

        async renderPdfLinks(num, container=$('#pdfCanvasContainer'), viewport=null){
            if(!this.pdfDoc)return;

            if(!container)return;
            const doc=this.pdfDoc;
            const single=container.id==='pdfCanvasContainer';
            const token=container._linkToken=(container._linkToken||0)+1;
            let layer=container.querySelector('.pdf-link-layer');
            if(!layer){
                layer=document.createElement('div');
                if(single)layer.id='pdfLinkLayer';
                layer.className='pdf-link-layer';
                Object.assign(layer.style,{
                    position:'absolute',
                    inset:'0',
                    zIndex:'30',
                    pointerEvents:'auto'
                });
                container.appendChild(layer);
            }else if(layer.parentElement===container){
                container.appendChild(layer);
            }

            layer.innerHTML='';
            layer.style.width='100%';
            layer.style.height='100%';
            layer.style.zIndex=single&&this.editMode?'1':'30';
            layer.style.pointerEvents='none';

            const self=this;

            const addHotspot=(left,top,width,height,url,dest,title)=>{
                if(width<2||height<2)return;

                const hotspot=document.createElement('a');
                let safeUrl=null;
                if(url){try{const u=new URL(/^www\./i.test(url.trim())?'https://'+url.trim():url.trim());if(['http:','https:','mailto:','tel:'].includes(u.protocol))safeUrl=u.href;}catch(e){}}
                if(!safeUrl&&!dest)return;
                hotspot.href=safeUrl||'#';
                if(safeUrl){hotspot.target='_blank';hotspot.rel='noopener noreferrer';}
                hotspot.className='pdf-link-hotspot';
                hotspot.title=title||url||'Открыть ссылку';

                Object.assign(hotspot.style,{
                    position:'absolute',
                    left:left+'px',
                    top:top+'px',
                    width:width+'px',
                    height:height+'px',
                    display:'block',
                    cursor:'pointer',
                    background:'rgba(0,0,0,0)',
                    zIndex:'31',
                    pointerEvents:single&&self.editMode?'none':'auto'
                });

                hotspot.addEventListener('pointerdown',e=>{
                    e.stopPropagation();
                });

                hotspot.addEventListener('click',async e=>{
                    e.stopPropagation();
                    if(single&&self.editMode){e.preventDefault();return;}
                    if(safeUrl)return;
                    e.preventDefault();

                    if(dest){
                        try{
                            let resolved=dest;
                            if(typeof resolved==='string')resolved=await self.pdfDoc.getDestination(resolved);
                            if(!resolved)return;
                            const pageIndex=typeof resolved[0]==='number'?resolved[0]:await doc.getPageIndex(resolved[0]);
                            self.goToPage(pageIndex+1);
                        }catch(err){
                            console.log('PDF internal link error',err);
                        }
                    }
                });

                layer.appendChild(hotspot);
            };

            try{
                const page=await doc.getPage(num);
                viewport=viewport||page.getViewport({scale:this.zoom,rotation:this.rotation});
                const valid=()=>this.pdfDoc===doc&&container._linkToken===token&&container.isConnected&&(!single||this.currentPage===num&&this.viewMode==='single');

                /* 1. Настоящие PDF-аннотации ссылок */
                const annotations=await page.getAnnotations({intent:'display'});
                if(!valid())return;
                for(const ann of annotations){
                    if(ann.subtype!=='Link'||!ann.rect)continue;

                    const rect=viewport.convertToViewportRectangle(ann.rect);
                    const left=Math.min(rect[0],rect[2]);
                    const top=Math.min(rect[1],rect[3]);
                    const width=Math.abs(rect[2]-rect[0]);
                    const height=Math.abs(rect[3]-rect[1]);

                    addHotspot(
                        left,top,width,height,
                        ann.url||ann.unsafeUrl||null,
                        ann.dest||null,
                        ann.title||null
                    );
                }

                /* 2. Если в PDF ссылка просто напечатана текстом, делаем её кликабельной сами */
                const tc=await page.getTextContent();
                if(!valid())return;
                const urlRe=/((?:https?:\/\/|www\.)[^\s<>"']+)/ig;

                for(const item of tc.items){
                    if(!item.str)continue;

                    const matches=[...item.str.matchAll(urlRe)];
                    if(!matches.length)continue;

                    const tx=pdfjsLib.Util.transform(viewport.transform,item.transform);
                    const fontHeight=Math.hypot(tx[2],tx[3])||Math.abs(item.height*this.zoom)||14;
                    const totalWidth=Math.abs(item.width*this.zoom)||Math.abs(tx[0])||1;

                    for(const m of matches){
                        const url=m[0].replace(/[),.;!?]+$/,'');
                        const before=item.str.slice(0,m.index);
                        const charWidth=item.str.length?totalWidth/item.str.length:totalWidth;
                        const left=tx[4]+before.length*charWidth;
                        const top=tx[5]-fontHeight;
                        const width=Math.max(charWidth*url.length,12);
                        const height=Math.max(fontHeight*1.3,12);

                        addHotspot(left,top,width,height,url,null,url);
                    }
                }
            }catch(e){
                console.log('PDF links error',e);
            }
        },

        renderAnnotations(){
            const layer=$('#annotationsLayer');
            layer.innerHTML='';
            layer.style.pointerEvents=this.editMode?'auto':'none';

            const container=$('#pdfCanvasContainer');
            const cw=parseFloat(container.style.width)||container.clientWidth||1;
            const ch=parseFloat(container.style.height)||container.clientHeight||1;

            this.annotations.filter(a=>a.page===this.currentPage).forEach(a=>{
                const baseZoom=a.zoom||this.zoom;
                const scale=this.zoom/baseZoom;

                if(a.type==='draw'){
                    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
                    svg.classList.add('annotation','annotation-draw');
                    svg.dataset.id=a.id;
                    Object.assign(svg.style,{
                        position:'absolute',
                        inset:'0',
                        width:'100%',
                        height:'100%',
                        overflow:'visible',
                        pointerEvents:this.editMode?'auto':'none'
                    });

                    const poly=document.createElementNS('http://www.w3.org/2000/svg','polyline');
                    const points=Array.isArray(a.normPoints)
                        ? a.normPoints.map(p=>({x:p.x*cw,y:p.y*ch}))
                        : (a.points||[]).map(p=>({x:p.x*scale,y:p.y*scale}));

                    poly.setAttribute('points',points.map(p=>p.x+','+p.y).join(' '));
                    poly.setAttribute('fill','none');
                    poly.setAttribute('stroke',a.color||'#000');
                    poly.setAttribute('stroke-width',(a.size||2)*scale);
                    poly.setAttribute('stroke-linecap','round');
                    poly.setAttribute('stroke-linejoin','round');
                    poly.style.pointerEvents='stroke';
                    svg.appendChild(poly);
                    layer.appendChild(svg);
                    return;
                }

                const el=document.createElement('div');
                el.className='annotation annotation-'+a.type;
                el.dataset.id=a.id;

                const x=typeof a.normX==='number' ? a.normX*cw : (a.x||0)*scale;
                const y=typeof a.normY==='number' ? a.normY*ch : (a.y||0)*scale;
                const w=typeof a.normW==='number' ? a.normW*cw : (a.w||1)*scale;
                const h=typeof a.normH==='number' ? a.normH*ch : (a.h||1)*scale;

                Object.assign(el.style,{
                    position:'absolute',
                    left:x+'px',
                    top:y+'px',
                    width:w+'px',
                    height:h+'px',
                    boxSizing:'border-box',
                    pointerEvents:this.editMode?'auto':'none'
                });

                if(a.type==='text'){
                    el.textContent=a.text||'';
                    el.style.color=a.color||'#000';
                    el.style.fontSize=((a.fontSize||14)*scale)+'px';
                    el.style.whiteSpace='pre-wrap';
                    el.style.padding=(2*scale)+'px '+(4*scale)+'px';
                    el.style.height='auto';
                    el.style.minHeight=h+'px';
                    el.style.overflowWrap='anywhere';
                    el.style.touchAction='none';
                    el.style.cursor=this.editMode?'move':'default';
                    if(this.selectedAnnotation===a.id)el.classList.add('selected');
                    const handle=document.createElement('span');
                    handle.title='Изменить размер текстового поля';
                    Object.assign(handle.style,{position:'absolute',right:'-7px',bottom:'-7px',width:'16px',height:'16px',background:'#1685ff',border:'2px solid white',borderRadius:'4px',boxSizing:'border-box',cursor:'nwse-resize',touchAction:'none',zIndex:'2'});
                    // Only the selected text field shows its resize handle.
                    const syncHandle=()=>{handle.style.display=this.editMode&&el.classList.contains('selected')?'block':'none';};
                    el.appendChild(handle);syncHandle();
                    const observer=new MutationObserver(syncHandle);
                    observer.observe(el,{attributes:true,attributeFilter:['class']});
                    let drag=null,lastTap=0;
                    el.addEventListener('pointerdown',e=>{
                        if(!this.editMode||this.deleteHighlightMode||e.button!==0)return;
                        e.preventDefault();e.stopPropagation();
                        $$('.annotation.selected').forEach(n=>n.classList.remove('selected'));
                        el.classList.add('selected');this.selectedAnnotation=a.id;
                        drag={id:e.pointerId,x:e.clientX,y:e.clientY,left:parseFloat(el.style.left),top:parseFloat(el.style.top),width:el.offsetWidth,height:el.offsetHeight,resize:e.target===handle,moved:false};
                        el.setPointerCapture(e.pointerId);
                    });
                    el.addEventListener('pointermove',e=>{
                        if(!drag||drag.id!==e.pointerId)return;
                        const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
                        if(Math.hypot(dx,dy)>4)drag.moved=true;
                        if(!drag.moved)return;
                        if(drag.resize){
                            el.style.width=Math.max(24,Math.min(cw-drag.left,drag.width+dx))+'px';
                            el.style.minHeight=Math.max(16,Math.min(ch-drag.top,drag.height+dy))+'px';
                            return;
                        }
                        el.style.left=Math.max(0,Math.min(cw-el.offsetWidth,drag.left+dx))+'px';
                        el.style.top=Math.max(0,Math.min(ch-el.offsetHeight,drag.top+dy))+'px';
                    });
                    el.addEventListener('pointerup',e=>{
                        if(!drag||drag.id!==e.pointerId)return;
                        e.stopPropagation();
                        const {moved,resize}=drag;drag=null;
                        if(moved){
                            const before={...a};
                            if(resize){
                                a.w=parseFloat(el.style.width)/scale;
                                a.h=parseFloat(el.style.minHeight)/scale;
                                if(typeof a.normW==='number')a.normW=parseFloat(el.style.width)/cw;
                                if(typeof a.normH==='number')a.normH=parseFloat(el.style.minHeight)/ch;
                            }
                            a.x=parseFloat(el.style.left)/scale;a.y=parseFloat(el.style.top)/scale;
                            if(typeof a.normX==='number')a.normX=parseFloat(el.style.left)/cw;
                            if(typeof a.normY==='number')a.normY=parseFloat(el.style.top)/ch;
                            this.recordTextChange(before,a);lastTap=0;
                        }else if(resize){lastTap=0;}else if(Date.now()-lastTap<350){lastTap=0;this.editTextAnnotation(a);}
                        else lastTap=Date.now();
                    });
                    el.addEventListener('pointercancel',()=>{if(drag){drag=null;this.renderAnnotations();}});

                }else if(a.type==='highlight'){
                    el.style.background=(a.color||'#FFEB3B')+'55';
                }else if(a.type==='underline'){
                    el.style.borderBottom=Math.max(1,2*scale)+'px solid '+(a.color||'#FFEB3B');
                }else if(a.type==='strikethrough'){
                    el.style.height='0';
                    el.style.top=(y+h/2)+'px';
                    el.style.borderBottom=Math.max(1,2*scale)+'px solid '+(a.color||'#FFEB3B');
                }else if(a.type==='rect'){
                    el.style.border=Math.max(1,(a.size||2)*scale)+'px solid '+(a.color||'#000');
                    el.style.background='transparent';
                }else if(a.type==='line'){
                    el.style.height=Math.max(1,(a.size||2)*scale)+'px';
                    el.style.background=a.color||'#000';
                    el.style.transformOrigin='0 50%';
                    el.style.transform='rotate('+(a.angle||0)+'deg)';
                }

                layer.appendChild(el);
            });
        },

        goToPage(num){
            if(!this.pdfDoc)return;
            num=Math.max(1,Math.min(this.totalPages,num));
            this.currentPage=num;
            if(this.viewMode==='continuous'){
                this.renderContinuous();
            }else if(this.viewMode==='double'){
                this.renderDouble();
            }else{
                this.renderPage(num);
            }
            document.getElementById('pageInput').value=num;
            document.getElementById('barPageInput').value=num;
            this.updateProgress();
            this.highlightThumbnail(num);
            this.savePageState();
        },

        async renderContinuous(){
            if(!this.pdfDoc)return;
            const viewer=$('#pdfViewer');
            const token=this._viewRenderToken=(this._viewRenderToken||0)+1;
            viewer.replaceChildren();
            viewer.style.display='block';
            viewer.style.overflow='auto';
            const start=Math.max(1,this.currentPage-2);
            const end=Math.min(this.totalPages,this.currentPage+4);
            for(let i=start;i<=end;i++){
                if(token!==this._viewRenderToken||this.viewMode!=='continuous')return;
                const page=await this.pdfDoc.getPage(i);
                if(token!==this._viewRenderToken)return;
                const vp=page.getViewport({scale:this.zoom,rotation:this.rotation});
                const wrapper=document.createElement('div');
                wrapper.className='continuous-page';
                wrapper.style.cssText='position:relative;width:max-content;margin:8px auto;';
                wrapper.dataset.page=i;
                const canvas=document.createElement('canvas');
                const ratio=Math.min(Math.max(2,window.devicePixelRatio||1),Math.sqrt(12000000/(vp.width*vp.height)),8192/vp.width,8192/vp.height);
                canvas.width=Math.ceil(vp.width*ratio);
                canvas.height=Math.ceil(vp.height*ratio);
                canvas.style.cssText='display:block;flex:none;image-rendering:auto;box-shadow:0 2px 12px rgba(0,0,0,.3)';
                canvas.style.width=vp.width+'px';
                canvas.style.height=vp.height+'px';
                wrapper.appendChild(canvas);
                viewer.appendChild(wrapper);
                try{
                    await page.render({canvasContext:canvas.getContext('2d'),viewport:vp,transform:[ratio,0,0,ratio,0,0]}).promise;
                    if(token===this._viewRenderToken)await this.renderPdfLinks(i,wrapper,vp);
                }catch(e){
                    if(token===this._viewRenderToken)console.error('Continuous render error',e);
                }
            }
        },

        async renderDouble(){
            if(!this.pdfDoc)return;
            const token=this._viewRenderToken=(this._viewRenderToken||0)+1;
            const viewer=$('#pdfViewer');
            viewer.replaceChildren();
            viewer.style.display='flex';
            viewer.style.justifyContent='flex-start';
            viewer.style.alignItems='flex-start';
            viewer.style.overflow='auto';
            const spread=document.createElement('div');
            spread.style.cssText='display:flex;flex:none;gap:12px;width:max-content;margin:16px auto;align-items:flex-start';
            viewer.appendChild(spread);
            for(let i=this.currentPage;i<=Math.min(this.totalPages,this.currentPage+1);i++){
                if(token!==this._viewRenderToken||this.viewMode!=='double')return;
                const page=await this.pdfDoc.getPage(i);
                if(token!==this._viewRenderToken)return;
                const vp=page.getViewport({scale:this.zoom,rotation:this.rotation});
                const canvas=document.createElement('canvas');
                const ratio=Math.min(Math.max(2,window.devicePixelRatio||1),Math.sqrt(12000000/(vp.width*vp.height)),8192/vp.width,8192/vp.height);
                canvas.width=Math.ceil(vp.width*ratio);
                canvas.height=Math.ceil(vp.height*ratio);
                canvas.style.cssText='display:block;flex:none;image-rendering:auto;box-shadow:0 2px 12px rgba(0,0,0,.3)';
                canvas.style.width=vp.width+'px';
                canvas.style.height=vp.height+'px';
                const wrapper=document.createElement('div');
                wrapper.style.cssText='position:relative;flex:none;width:'+vp.width+'px;height:'+vp.height+'px';
                wrapper.appendChild(canvas);
                spread.appendChild(wrapper);
                try{
                    await page.render({canvasContext:canvas.getContext('2d'),viewport:vp,transform:[ratio,0,0,ratio,0,0]}).promise;
                    if(token===this._viewRenderToken)await this.renderPdfLinks(i,wrapper,vp);
                }catch(e){
                    if(token===this._viewRenderToken)console.error('Double render error',e);
                }
            }
        },

        setViewMode(mode){
            if(!this.pdfDoc)return;
            this._singleRenderToken=(this._singleRenderToken||0)+1;
            this._viewRenderToken=(this._viewRenderToken||0)+1;
            if(this._renderTask){try{this._renderTask.cancel();}catch(e){}this._renderTask=null;}
            const viewer=$('#pdfViewer');
            if(!this._singlePageContainer)this._singlePageContainer=$('#pdfCanvasContainer');
            if(mode!=='single'&&this._singlePageContainer)this._singlePageContainer.classList.remove('wide-pan');
            this.viewMode=mode;
            $$('.view-btn').forEach(b=>b.classList.remove('active'));
            if(mode==='single')$('#btnViewSingle').classList.add('active');
            if(mode==='double')$('#btnViewDouble').classList.add('active');
            if(mode==='continuous')$('#btnViewContinuous').classList.add('active');
            if(mode==='single'){
                viewer.replaceChildren(this._singlePageContainer);
                viewer.style.display='flex';
                viewer.style.justifyContent='flex-start';
                viewer.style.alignItems='';
                viewer.style.overflowY='auto';
                viewer.style.overflowX='auto';
                this.renderPage(this.currentPage);
            }else if(mode==='double'){
                this.renderDouble();
            }else{
                this.renderContinuous();
            }
        },

        stepZoom(direction){
            const units=this.zoom*20;
            const next=direction>0?Math.floor(units+1e-8)+1:Math.ceil(units-1e-8)-1;
            this.setZoom(next/20);
        },

        setZoom(z){
            this.zoom=Math.max(0.25,Math.min(5,z));
            this.zoomMode='custom';
            this.updateZoomDisplay();
            if(this.viewMode==='continuous')this.renderContinuous();
            else if(this.viewMode==='double')this.renderDouble();
            else this.renderPage(this.currentPage);
        },

        fitPage(){
            if(!this.pdfDoc)return;
            this.pdfDoc.getPage(this.currentPage).then(page=>{
                const vp=page.getViewport({rotation:this.rotation});
                const viewerW=$('#pdfViewer').clientWidth-32;
                const viewerH=$('#pdfViewer').clientHeight-32;
                this.zoom=Math.min(viewerW/vp.width,viewerH/vp.height);
                this.updateZoomDisplay();
                this.renderPage(this.currentPage);
            });
        },

        fitWidth(){
            if(!this.pdfDoc)return;
            this.pdfDoc.getPage(this.currentPage).then(page=>{
                const vp=page.getViewport({rotation:this.rotation});
                const viewerW=$('#pdfViewer').clientWidth-32;
                this.zoom=viewerW/vp.width;
                this.updateZoomDisplay();
                this.renderPage(this.currentPage);
            });
        },

        updateZoomDisplay(){
            const pct=Math.round(this.zoom*100);
            document.getElementById('zoomValue').textContent=pct+'%';
            document.getElementById('barZoomValue').textContent=pct+'%';
            const select=$('#zoomSelect');
            const old=select.querySelector('option[data-custom-zoom]');
            if(old)old.remove();
            if(this.zoomMode==='fit-width'||this.zoomMode==='fit-page')select.value=this.zoomMode;
            else{
                if(!Array.from(select.options).some(o=>o.value===String(pct))){
                    const option=new Option(pct+'%',String(pct));
                    option.dataset.customZoom='1';
                    select.add(option);
                }
                select.value=String(pct);
            }
        },

        updateProgress(){
            const pct=Math.round((this.currentPage/this.totalPages)*100);
            document.getElementById('barProgressFill').style.width=pct+'%';
            document.getElementById('barPercent').textContent=pct+'%';
        },

        rotatePage(){
            this.rotation=(this.rotation+90)%360;
            this.renderPage(this.currentPage);
        },

        generateThumbnails(){
            const container=$('#thumbnailsContainer');
            container.innerHTML='';
            this._thumbObserverCleanup&&this._thumbObserverCleanup();
            for(let i=1;i<=this.totalPages;i++){
                const item=document.createElement('div');
                item.className='thumbnail-item';
                item.dataset.page=i;
                if(i===1)item.classList.add('active');
                const canvas=document.createElement('canvas');
                canvas.className='thumbnail-canvas';
                canvas.dataset.page=i;
                const label=document.createElement('div');
                label.className='thumbnail-label';
                label.textContent=i;
                item.appendChild(canvas);
                item.appendChild(label);
                item.addEventListener('click',()=>this.goToPage(i));
                container.appendChild(item);
            }
            if(typeof IntersectionObserver!=='undefined'){
                const obs=new IntersectionObserver(entries=>{
                    entries.forEach(entry=>{
                        if(entry.isIntersecting){
                            const c=entry.target;
                            if(!c.dataset.rendered){
                                c.dataset.rendered='1';
                                this.renderThumbnail(parseInt(c.dataset.page),c);
                            }
                            obs.unobserve(c);
                        }
                    });
                    if(!this._thumbsObs)this._thumbsObs=obs;
                },{root:container,rootMargin:'200px'});
                this._thumbsObs=obs;
                container.querySelectorAll('.thumbnail-canvas').forEach(c=>obs.observe(c));
                this._thumbObserverCleanup=()=>{obs.disconnect();this._thumbsObs=null;};
            }else{
                for(let i=1;i<=this.totalPages;i++){
                    const c=container.querySelector(`.thumbnail-canvas[data-page="${i}"]`);
                    if(c)this.renderThumbnail(i,c);
                }
            }
        },

        async renderThumbnail(num,canvas){
            if(!this.pdfDoc)return;
            const page=await this.pdfDoc.getPage(num);
            const vp=page.getViewport({scale:.2});
            canvas.width=vp.width;
            canvas.height=vp.height;
            const ctx=canvas.getContext('2d');
            await page.render({canvasContext:ctx,viewport:vp}).promise;
        },

        highlightThumbnail(num){
            $$('.thumbnail-item').forEach(t=>t.classList.remove('active'));
            const t=$(`.thumbnail-item[data-page="${num}"]`);
            if(t){t.classList.add('active');t.scrollIntoView({behavior:'smooth',block:'nearest'});}
        },

        async loadOutline(){
            if(!this.pdfDoc)return;
            try{
                const outline=await this.pdfDoc.getOutline();
                const list=$('#outlineList');
                if(!outline||outline.length===0){
                    list.innerHTML='<p class="empty-message">Оглавление отсутствует</p>';
                    return;
                }
                list.innerHTML='';
                const renderItems=(items,level)=>{
                    items.forEach(item=>{
                        const el=document.createElement('div');
                        el.className='outline-item level-'+level;
                        el.textContent=item.title;
                        el.addEventListener('click',()=>{
                            if(item.dest){
                                this.pdfDoc.getDestination(item.dest).then(dest=>{
                                    if(dest)this.pdfDoc.getPageIndex(dest[0]).then(idx=>this.goToPage(idx+1));
                                });
                            }
                        });
                        list.appendChild(el);
                        if(item.items&&item.items.length)renderItems(item.items,level+1);
                    });
                };
                renderItems(outline,0);
            }catch(e){console.log('Outline error',e);}
        },

        async doSearch(query){
            this.currentSearch=query;
            this.searchResults=[];
            this.searchIndex=-1;
            if(!query||query.length<2){
                $('#searchCount').textContent='0 из 0';
                return;
            }
            const lower=query.toLowerCase();
            for(let i=1;i<=this.totalPages;i++){
                const page=await this.pdfDoc.getPage(i);
                const tc=await page.getTextContent();
                tc.items.forEach(item=>{
                    if(item.str.toLowerCase().includes(lower)){
                        this.searchResults.push({page:i,str:item.str,transform:item.transform});
                    }
                });
            }
            if(this.searchResults.length>0){
                this.searchIndex=0;
                this.goToPage(this.searchResults[0].page);
            }
            $('#searchCount').textContent=(this.searchResults.length>0?(this.searchIndex+1):0)+' из '+this.searchResults.length;
        },

        searchPrev(){
            if(this.searchResults.length===0)return;
            this.searchIndex=(this.searchIndex-1+this.searchResults.length)%this.searchResults.length;
            this.goToPage(this.searchResults[this.searchIndex].page);
            $('#searchCount').textContent=(this.searchIndex+1)+' из '+this.searchResults.length;
        },

        searchNext(){
            if(this.searchResults.length===0)return;
            this.searchIndex=(this.searchIndex+1)%this.searchResults.length;
            this.goToPage(this.searchResults[this.searchIndex].page);
            $('#searchCount').textContent=(this.searchIndex+1)+' из '+this.searchResults.length;
        },

        startTextSelection(e){
            const rect=e.target.closest('.pdf-canvas-container').getBoundingClientRect();
            const x=e.clientX-rect.left;
            const y=e.clientY-rect.top;
            const id='ann_'+Date.now();
            const ann={id,type:this.currentTool,page:this.currentPage,x,y,w:120,h:24,color:this.editColor,text:'Текст',fontSize:parseInt($('#editSize').value)||14,zoom:this.zoom};
            this.pushAnnotation(ann);
            this.renderAnnotations();
        },

        addShapeAnnotation(e){
            const rect=e.target.closest('.pdf-canvas-container').getBoundingClientRect();
            const x=e.clientX-rect.left;
            const y=e.clientY-rect.top;
            const id='ann_'+Date.now();
            if(this.currentTool==='text'){
                $('#textModal').style.display='flex';
                $('#addTextInput').value='';
                    delete $('#textModal').dataset.editId;
                $('#textModal').dataset.x=x;
                $('#textModal').dataset.y=y;
                return;
            }
            const ann={id,type:this.currentTool,page:this.currentPage,x,y,w:100,h:this.currentTool==='rect'?60:2,color:this.editColor,size:parseInt($('#editSize').value)||2,zoom:this.zoom};
            if(this.currentTool==='line')ann.angle=0;
            this.pushAnnotation(ann);
            this.renderAnnotations();
        },

        recordTextChange(before,after){
            this.history=this.history.slice(0,this.historyIndex+1);
            this.history.push({action:'update',before:{...before},data:{...after}});
            this.historyIndex++;this.saveAnnotations();
        },

        editTextAnnotation(a){
            const modal=$('#textModal');modal.dataset.editId=a.id;
            $('#addTextInput').value=a.text||'';
            $('#textColor').value=a.color||'#000000';
            $('#textFontSize').value=a.fontSize||14;
            modal.style.display='flex';
        },

        saveTextAnnotation(){
            const x=parseFloat($('#textModal').dataset.x);
            const y=parseFloat($('#textModal').dataset.y);
            const text=$('#addTextInput').value;
            if(!text.trim())return;
            const editId=$('#textModal').dataset.editId;
            if(editId){
                const a=this.annotations.find(a=>a.id===editId);
                if(a){const before={...a};a.text=text;a.color=$('#textColor').value;a.fontSize=parseInt($('#textFontSize').value)||14;this.recordTextChange(before,a);}
                delete $('#textModal').dataset.editId;
                $('#textModal').style.display='none';this.renderAnnotations();return;
            }
            const ann={id:'ann_'+Date.now(),type:'text',page:this.currentPage,x,y,w:200,h:30,color:$('#textColor').value,text,fontSize:parseInt($('#textFontSize').value)||14,zoom:this.zoom};
            this.pushAnnotation(ann);
            this.renderAnnotations();
            $('#textModal').style.display='none';
        },

        pushAnnotation(ann){
            const c=$('#pdfCanvasContainer');
            const w=c&&parseFloat(c.style.width),h=c&&parseFloat(c.style.height);
            if(w>0&&h>0){
                if(ann.type==='draw')ann.normPoints=ann.points.map(p=>({x:p.x/w,y:p.y/h}));
                else {ann.normX=ann.x/w;ann.normY=ann.y/h;ann.normW=ann.w/w;ann.normH=ann.h/h;}
            }
            this.history=this.history.slice(0,this.historyIndex+1);
            this.annotations.push(ann);
            this.history.push({action:'add',data:ann});
            this.historyIndex++;
            this.saveAnnotations();
        },

        undo(){
            if(this.historyIndex<0)return;
            const h=this.history[this.historyIndex];
            if(h.action==='update'){this.annotations=this.annotations.map(a=>a.id===h.data.id?{...h.before}:a);}
            else if(h.action==='add'){
                this.annotations=this.annotations.filter(a=>a.id!==h.data.id);
            }else if(h.action==='delete'){
                this.annotations.push(h.data);
            }
            this.historyIndex--;
            this.renderAnnotations();
            this.saveAnnotations();
        },

        redo(){
            if(this.historyIndex>=this.history.length-1)return;
            this.historyIndex++;
            const h=this.history[this.historyIndex];
            if(h.action==='update'){this.annotations=this.annotations.map(a=>a.id===h.data.id?{...h.data}:a);}
            else if(h.action==='add'){
                this.annotations.push(h.data);
            }else if(h.action==='delete'){
                this.annotations=this.annotations.filter(a=>a.id!==h.data.id);
            }
            this.renderAnnotations();
            this.saveAnnotations();
        },

        deleteSelected(){
            if(!this.selectedAnnotation)return;
            const ann=this.annotations.find(a=>a.id===this.selectedAnnotation);
            if(!ann)return;
            this.history=this.history.slice(0,this.historyIndex+1);
            this.history.push({action:'delete',data:ann});
            this.historyIndex++;
            this.annotations=this.annotations.filter(a=>a.id!==this.selectedAnnotation);
            this.selectedAnnotation=null;
            this.renderAnnotations();
            this.saveAnnotations();
        },

        lockAnnotationsToPage(){
            const container=$('#pdfCanvasContainer');
            if(!container||!this.pdfDoc)return;

            const w=parseFloat(container.style.width)||container.clientWidth||1;
            const h=parseFloat(container.style.height)||container.clientHeight||1;

            this.annotations.forEach(a=>{
                if(a.page!==this.currentPage)return;

                const baseZoom=a.zoom||this.zoom;
                const scale=this.zoom/baseZoom;

                if(a.type==='draw'&&Array.isArray(a.points)){
                    const pts=a.points.map(p=>({x:p.x*scale,y:p.y*scale}));
                    if(!Array.isArray(a.normPoints))a.normPoints=pts.map(p=>({x:p.x/w,y:p.y/h}));
                    a.points=a.normPoints.map(p=>({x:p.x*w,y:p.y*h}));
                }else{
                    const x=(a.x||0)*scale;
                    const y=(a.y||0)*scale;
                    const aw=(a.w||0)*scale;
                    const ah=(a.h||0)*scale;

                    if(typeof a.normX!=='number')a.normX=x/w;
                    a.x=a.normX*w;
                    if(typeof a.normY!=='number')a.normY=y/h;
                    a.y=a.normY*h;
                    if(typeof a.normW!=='number')a.normW=aw/w;
                    a.w=a.normW*w;
                    if(typeof a.normH!=='number')a.normH=ah/h;
                    a.h=a.normH*h;
                }

                if(a.fontSize)a.fontSize*=scale;
                if(a.size)a.size*=scale;
                a.zoom=this.zoom;
            });

            this.saveAnnotations();
            this.renderAnnotations();
            this.showToast('Выделения сохранены');
        },

        addBookmark(){
            $('#bookmarkModal').style.display='flex';
            $('#bookmarkName').value='';
            $('#bookmarkPageNum').textContent=this.currentPage;
        },

        saveBookmark(){
            const name=$('#bookmarkName').value.trim();
            if(!name)return;
            this.bookmarks.push({id:'bm_'+Date.now(),name,page:this.currentPage,date:new Date().toLocaleDateString('ru-RU')});
            this.saveBookmarks();
            this.renderBookmarks();
            $('#bookmarkModal').style.display='none';
            this.showToast('Закладка добавлена');
        },

        renderBookmarks(){
            const list=$('#bookmarksList');
            if(!this.bookmarks.length){list.innerHTML='<p class="empty-message">Нет закладок</p>';return;}
            list.innerHTML='';
            this.bookmarks.forEach(bm=>{
                const el=document.createElement('div');
                el.className='bookmark-item';
                el.innerHTML=`<div class="bm-title">${bm.name}</div><div class="bm-page">Стр. ${bm.page} · ${bm.date}</div><div class="note-actions"><button class="bm-delete" data-id="${bm.id}">Удалить</button></div>`;
                el.querySelector('.bm-title').addEventListener('click',()=>this.goToPage(bm.page));
                el.querySelector('.bm-delete').addEventListener('click',e=>{
                    e.stopPropagation();
                    this.bookmarks=this.bookmarks.filter(b=>b.id!==bm.id);
                    this.saveBookmarks();
                    this.renderBookmarks();
                });
                list.appendChild(el);
            });
        },

        addNote(){
            $('#noteModal').style.display='flex';
            $('#noteTitle').value='';
            $('#noteText').value='';
            $('#notePageNum').textContent=this.currentPage;
        },

        saveNote(){
            const title=$('#noteTitle').value.trim();
            const text=$('#noteText').value.trim();
            if(!title&&!text)return;
            this.notes.push({id:'nt_'+Date.now(),title,title,text,text,page:this.currentPage,date:new Date().toLocaleDateString('ru-RU')});
            this.saveNotes();
            this.renderNotes();
            $('#noteModal').style.display='none';
            this.showToast('Заметка добавлена');
        },

        renderNotes(){
            const list=$('#notesList');
            if(!this.notes.length){list.innerHTML='<p class="empty-message">Нет заметок</p>';return;}
            list.innerHTML='';
            this.notes.forEach(nt=>{
                const el=document.createElement('div');
                el.className='note-item';
                el.innerHTML=`<div class="note-title">${nt.title||'Без названия'}</div><div class="note-text">${nt.text||''}</div><div class="note-date">Стр. ${nt.page} · ${nt.date}</div><div class="note-actions"><button class="note-delete" data-id="${nt.id}">Удалить</button></div>`;
                el.querySelector('.note-title').addEventListener('click',()=>this.goToPage(nt.page));
                el.querySelector('.note-delete').addEventListener('click',e=>{
                    e.stopPropagation();
                    this.notes=this.notes.filter(n=>n.id!==nt.id);
                    this.saveNotes();
                    this.renderNotes();
                });
                list.appendChild(el);
            });
        },

        printPDF(){
            if(!this.fileData){this.showToast('Нет файла для печати');return;}
            const blob=new Blob([this.fileData],{type:'application/pdf'});
            const url=URL.createObjectURL(blob);
            const w=window.open(url);
            if(w){w.onload=()=>{w.print();};}
            this.showToast('Откройте диалог печати (Ctrl+P)');
        },

        downloadPDF(){
            if(!this.fileData){this.showToast('Нет файла для скачивания');return;}
            const blob=new Blob([this.fileData],{type:'application/pdf'});
            const url=URL.createObjectURL(blob);
            const a=document.createElement('a');
            a.href=url;a.download=this.fileName;document.body.appendChild(a);a.click();
            setTimeout(()=>{document.body.removeChild(a);URL.revokeObjectURL(url);},100);
            this.showToast('Файл скачан');
        },

        saveCopy(){
            if(!this.fileData){this.showToast('Нет файла для сохранения');return;}
            this.downloadPDF();
            this.showToast('Копия сохранена');
        },

        getSavedData(){
            try{return JSON.parse(localStorage.getItem('doc_'+this.fileId));}catch(e){return null;}
        },

        savePageState(){
            const data={currentPage:this.currentPage,zoom:this.zoom,zoomMode:this.zoomMode};
            localStorage.setItem('doc_'+this.fileId,JSON.stringify(data));
        },

        saveAnnotations(){
            localStorage.setItem('ann_'+this.fileId,JSON.stringify(this.annotations));
        },

        loadData(){
            try{
                const anns=localStorage.getItem('ann_'+this.fileId);
                if(anns)this.annotations=JSON.parse(anns);
                const bms=localStorage.getItem('bm_'+this.fileId);
                if(bms)this.bookmarks=JSON.parse(bms);
                const nts=localStorage.getItem('nt_'+this.fileId);
                if(nts)this.notes=JSON.parse(nts);
            }catch(e){}
            this.renderBookmarks();
            this.renderNotes();
        },

        saveBookmarks(){localStorage.setItem('bm_'+this.fileId,JSON.stringify(this.bookmarks));},
        saveNotes(){localStorage.setItem('nt_'+this.fileId,JSON.stringify(this.notes));},

        getRecentDocs(){
            try{return JSON.parse(localStorage.getItem('recentDocs')||'[]');}catch(e){return[];}
        },

        saveRecentDocs(docs){localStorage.setItem('recentDocs',JSON.stringify(docs));},

        updateRecentDocs(){
            let docs=this.getRecentDocs();
            docs=docs.filter(d=>d.id!==this.fileId);
            docs.unshift({id:this.fileId,name:this.fileName,date:new Date().toLocaleDateString('ru-RU')});
            if(docs.length>20)docs=docs.slice(0,20);
            this.saveRecentDocs(docs);
            this.renderRecentDocs();
        },

        renderRecentDocs(){
            const docs=this.getRecentDocs();
            const section=$('#recentSection');
            const grid=$('#recentGrid');
            if(!docs.length){section.style.display='none';return;}
            section.style.display='block';
            grid.innerHTML='';
            docs.forEach(doc=>{
                const el=document.createElement('div');
                el.className='recent-item';
                el.innerHTML=`<div class="recent-item-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline></svg></div><div class="recent-item-info"><div class="recent-item-name">${doc.name}</div><div class="recent-item-meta">${doc.date}</div></div><button class="recent-item-delete" data-id="${doc.id}"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg></button>`;
                el.addEventListener('click',e=>{
                    if(e.target.closest('.recent-item-delete'))return;
                    self.openRecentDoc(doc.id,doc.name);
                });
                el.querySelector('.recent-item-delete').addEventListener('click',e=>{
                    e.stopPropagation();
                    const id=e.currentTarget.dataset.id;
                    const list=self.getRecentDocs().filter(d=>d.id!==id);
                    self.saveRecentDocs(list);
                    self.deleteFileFromDB(id);
                    self.renderRecentDocs();
                });
                grid.appendChild(el);
            });
            var self=this;
        },

        async openRecentDoc(fileId,fileName,silent){
            if(!silent)this.showToast('Загрузка...');
            this.fileName=fileName;
            this.fileId=fileId;
            this.showUI();
            document.getElementById('docTitle').textContent=fileName;

            let data=null;
            let lastError=null;

            // После перезагрузки страницы IndexedDB иногда ещё не успевает
            // полностью открыть соединение. Несколько коротких повторов не дают
            // временной ошибке выглядеть как потерянный PDF.
            for(let attempt=0;attempt<4;attempt++){
                try{
                    await this._openDB();
                    data=await this.loadFileFromDB(fileId);
                    if(data&&data.length)break;
                }catch(e){
                    lastError=e;
                    console.log('DB load attempt '+(attempt+1)+' failed',e);
                    this._dbConn=null;
                    this._dbOpenPromise=null;
                }

                if(attempt<3){
                    await new Promise(resolve=>setTimeout(resolve,150*(attempt+1)));
                }
            }

            if(!data||!data.length){
                console.log('PDF data not available after retries',lastError||'no data');
                if(silent){
                    localStorage.removeItem('lastOpenedFileId');
                }else{
                    this.showToast('Файл сейчас не удалось открыть. Выберите исходный PDF заново.');
                }

                // ВАЖНО: здесь ничего не удаляем ни из recentDocs, ни из IndexedDB.
                // Временная ошибка чтения не должна уничтожать сохранённый файл.
                this.goHome();
                return;
            }

            this.fileData=new Uint8Array(data);
            try{
                this.pdfDoc=await pdfjsLib.getDocument({data:this.fileData}).promise;
            }catch(e){
                console.log('PDF parse error, data length='+data.length,e);
                if(silent){
                    localStorage.removeItem('lastOpenedFileId');
                }else{
                    this.showToast('Не удалось прочитать PDF. Откройте исходный файл заново.');
                }

                // Даже при ошибке PDF.js сохранённую копию автоматически не удаляем.
                this.goHome();
                return;
            }

            this._pageCache={};
            this.totalPages=this.pdfDoc.numPages;
            this.currentPage=1;
            this.rotation=0;
            this.annotations=[];
            this.bookmarks=[];
            this.notes=[];
            this.history=[];
            this.historyIndex=-1;

            document.getElementById('totalPages').textContent=this.totalPages;
            document.getElementById('barTotalPages').textContent=this.totalPages;
            this.updateZoomDisplay();

            const saved=this.getSavedData();
            const startPage=(saved&&saved.currentPage>1)?saved.currentPage:1;
            this.goToPage(startPage);
            this.loadData();
            this.loadOutline();
            this.generateThumbnails();
            this.updateRecentDocs();
            localStorage.setItem('lastOpenedFileId',this.fileId);
        },

        _openDB(){
            if(this._dbConn)return Promise.resolve(this._dbConn);
            if(this._dbOpenPromise)return this._dbOpenPromise;

            this._dbOpenPromise=new Promise((resolve,reject)=>{
                const req=indexedDB.open('DocumentsPDF',3);

                req.onupgradeneeded=e=>{
                    const db=e.target.result;
                    if(!db.objectStoreNames.contains('files')){
                        db.createObjectStore('files');
                    }
                };

                req.onsuccess=e=>{
                    this._dbConn=e.target.result;
                    this._dbConn.onclose=()=>{
                        this._dbConn=null;
                        this._dbOpenPromise=null;
                    };
                    this._dbConn.onversionchange=()=>{
                        this._dbConn.close();
                        this._dbConn=null;
                        this._dbOpenPromise=null;
                    };
                    resolve(this._dbConn);
                };

                req.onerror=()=>{
                    this._dbOpenPromise=null;
                    reject(req.error);
                };

                req.onblocked=()=>{
                    console.warn('IndexedDB open is blocked by another connection');
                };
            });

            return this._dbOpenPromise;
        },

        async saveFileToDB(id,data){
            const db=await this._openDB();
            return new Promise((resolve,reject)=>{
                const tx=db.transaction('files','readwrite');
                tx.objectStore('files').put(data,id);
                tx.oncomplete=()=>resolve();
                tx.onerror=()=>reject(tx.error);
            });
        },

        async loadFileFromDB(id){
            const db=await this._openDB();
            return new Promise((resolve,reject)=>{
                const tx=db.transaction('files','readonly');
                const r=tx.objectStore('files').get(id);
                r.onsuccess=()=>resolve(r.result);
                r.onerror=()=>reject(r.error);
            });
        },

        async deleteFileFromDB(id){
            const db=await this._openDB();
            return new Promise((resolve,reject)=>{
                const tx=db.transaction('files','readwrite');
                tx.objectStore('files').delete(id);
                tx.oncomplete=()=>resolve();
                tx.onerror=()=>reject(tx.error);
            });
        },

        showToast(msg){
            const t=$('#toast');
            const m=$('#toastMessage');
            m.textContent=msg;
            t.style.display='block';
            t.classList.add('show');
            setTimeout(()=>{t.classList.remove('show');setTimeout(()=>t.style.display='none',300);},2000);
        }
    };

    document.addEventListener('DOMContentLoaded',()=>{
        App.init();
        App.renderRecentDocs();
    });
